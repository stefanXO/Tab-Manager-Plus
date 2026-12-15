"use strict";

// The worker's side of Undo for closed tabs and windows (helpers/closeUndo.ts):
// it closes them (a window whose tabs all go as a window), and on Undo brings
// them back, through the browser's recently closed list when the optional
// "sessions" permission is held, by address otherwise. The popup may close
// while the browser asks for that permission (Firefox closes the toolbar
// popup to show its question), so the worker does the waiting: it hears of a
// yes on its own (permissions.onAdded), of a no from the popup if that still
// lives, and stops waiting after ANSWER_WAIT_MS.

import * as S from "@strings";
import * as browser from 'webextension-polyfill';
import {setLocalStorage} from "@helpers/storage";
import {holdWindow, releaseWindow} from "@background/limitHold";
import {ANSWER_WAIT_MS, SESSIONS_PERMISSION, closePlan, undoClose, livePending} from "@helpers/closeUndo";
import type {CloseRecord, CloseUndoBrowser, CloseUndoResult, PendingClose, RecentLike} from "@helpers/closeUndo";

// the closes under way: an Undo waits for them, so the browser's recently
// closed list has every tab of the close and none is still open
let closing : Promise<void> = Promise.resolve();

// `windowId`: a window's close button, the window goes with every tab in it
export function closeTabs(tabs : browser.Tabs.Tab[] = [], windowId? : number) : Promise<void> {
	const run = closing.then(() => typeof windowId === "number" ? browser.windows.remove(windowId).catch((e) => console.error(e)) : closeTabs_(tabs));
	closing = run.catch(() => {});
	return run;
}

async function closeTabs_(tabs : browser.Tabs.Tab[]) {
	const ids = tabs.map((t) => t.id).filter((id) : id is number => typeof id === "number");
	let plan = { windows: [] as number[], tabs: ids };
	try {
		plan = closePlan(ids, await browser.windows.getAll({ populate: true }));
	} catch (e) {
		console.error(e);
	}
	const want = new Set(ids);
	for (const windowId of plan.windows) {
		// a tab that came into the window since is not part of the close
		// (and not in the Undo): then the window's tabs close one by one
		let now : number[] = [];
		try {
			now = (await browser.tabs.query({ windowId })).map((t) => t.id).filter((id) : id is number => typeof id === "number");
		} catch (e) {
			console.error(e);
		}
		if (now.length === 0 || now.some((id) => !want.has(id))) {
			// from the right, as the rest (closePlan)
			plan.tabs.push(...now.filter((id) => want.has(id)).reverse());
			continue;
		}
		try {
			await browser.windows.remove(windowId);
		} catch (e) {
			console.error(e);
		}
	}
	for (const id of plan.tabs) {
		try {
			await browser.tabs.remove(id);
		} catch (e) {
			// closed meanwhile: the rest still close
			console.error(e);
		}
	}
}

// The Undos of closes whose page went with them (storage.session, a list):
// written only here, one change after the other, so two pages that close
// with their windows at once both keep theirs
let keeping : Promise<unknown> = Promise.resolve();
function changeKept<T>(change : (kept : PendingClose[]) => Promise<T>) : Promise<T> {
	const run = keeping.then(async () => change(livePending((await browser.storage.session.get(S.closeUndoPending))[S.closeUndoPending])));
	keeping = run.catch((e) => console.error(e));
	return run;
}
export function keepCloseUndo(pending : PendingClose | undefined) : Promise<void> {
	if (livePending(pending).length === 0) return Promise.resolve();
	return changeKept(async (kept) => {
		await browser.storage.session.set({ [S.closeUndoPending]: [...kept, pending!] });
	});
}
// what is kept, taken once (the list is emptied)
export function takeCloseUndo() : Promise<PendingClose[]> {
	return changeKept(async (kept) => {
		await browser.storage.session.remove(S.closeUndoPending);
		return kept;
	});
}

// the Undos waiting for the answer to the permission question
let waiting : (() => void)[] = [];

function answered() {
	const list = waiting;
	waiting = [];
	for (const go of list) go();
}

// the popup heard the answer (a no, or a yes this worker did not hear of)
export function closeUndoAnswered() : Promise<void> {
	answered();
	return Promise.resolve();
}

// must stay synchronous (see setupTabListeners)
export function setupCloseUndoListeners() {
	browser.permissions.onAdded.addListener(function (added) {
		if ((added.permissions || []).includes("sessions")) answered();
	});
}

// the sessions namespace only exists while the permission is held
function sessionsApi() : browser.Sessions.Static | undefined {
	const api = browser.sessions;
	return api && typeof api.restore === "function" && typeof api.getRecentlyClosed === "function" ? api : undefined;
}

// `wait`: the popup is asking for the "sessions" permission right now
export async function undoClosedTabs(record : CloseRecord | undefined, wait = false) : Promise<CloseUndoResult | undefined> {
	if (!record || !Array.isArray(record.steps)) return undefined;
	if (wait) {
		// registered before anything is awaited: the answer may come at once
		// (the wait is shorter than the time the browser leaves an idle worker)
		const answer = new Promise<void>((resolve) => {
			waiting.push(resolve);
			setTimeout(resolve, ANSWER_WAIT_MS);
		});
		// asked once: a no stands (helpers/closeUndo.ts asksForSessions);
		// if that cannot be stored, the Undo still goes on
		await setLocalStorage(S.closeUndoAsked, true).catch((e) => console.error(e));
		const has = await browser.permissions.contains(SESSIONS_PERMISSION).catch(() => false);
		if (!has) await answer;
	}
	// the close itself may still be under way
	await closing;
	const sessions = sessionsApi();
	// the tab limit leaves the tabs that come back where they were
	const held : number[] = [];
	const hold = (id : number | undefined) => {
		if (typeof id !== "number") return;
		holdWindow(id);
		held.push(id);
	};
	const api : CloseUndoBrowser = {
		firefox: IS_FIREFOX,
		log: (...args) => console.error(...args),
		openWindows: async () => {
			const windows = await browser.windows.getAll({ populate: true });
			for (const w of windows) hold(w.id);
			return windows.filter((w) => typeof w.id === "number").map((w) => ({ id: w.id!, activeTabId: (w.tabs || []).find((t) => t.active)?.id }));
		},
		createTab: (data) => browser.tabs.create(data),
		createWindow: async (data) => {
			const create : browser.Windows.CreateCreateDataType = { incognito: data.incognito };
			if (data.url) create.url = data.url;
			for (const key of ["left", "top", "width", "height"] as const) if (typeof data[key] === "number") create[key] = data[key];
			const w = await browser.windows.create(create);
			hold(w.id);
			// the new window's first tab, also where the browser does not list the tabs
			let first = (w.tabs || [])[0]?.id;
			if (first === undefined && typeof w.id === "number") first = (await browser.tabs.query({ windowId: w.id }).catch(() => []))[0]?.id;
			return { id: w.id, tabId: first };
		},
		updateTab: (tabId, data) => browser.tabs.update(tabId, data),
		moveTab: (tabId, windowId, index) => browser.tabs.move(tabId, { windowId, index }),
		placeWindow: (windowId, place) => browser.windows.update(windowId, place),
		setWindowState: (windowId, state) => browser.windows.update(windowId, { state: state as browser.Windows.WindowState }),
	};
	if (sessions) {
		api.recentlyClosed = () => sessions.getRecentlyClosed({}) as Promise<RecentLike[]>;
		api.restore = (sessionId) => sessions.restore(sessionId);
	}
	try {
		return await undoClose(record, api);
	} finally {
		for (const id of held) releaseWindow(id);
	}
}
