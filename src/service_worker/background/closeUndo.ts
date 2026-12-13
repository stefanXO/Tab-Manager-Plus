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
import {ANSWER_WAIT_MS, SESSIONS_PERMISSION, closePlan, undoClose} from "@helpers/closeUndo";
import type {CloseRecord, CloseUndoBrowser, CloseUndoResult, RecentLike} from "@helpers/closeUndo";

export async function closeTabs(tabs : browser.Tabs.Tab[] = []) {
	const ids = tabs.map((t) => t.id).filter((id) : id is number => typeof id === "number");
	let plan = { windows: [] as number[], tabs: ids };
	try {
		plan = closePlan(ids, await browser.windows.getAll({ populate: true }));
	} catch (e) {
		console.error(e);
	}
	for (const windowId of plan.windows) {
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
		// asked once: a no stands (helpers/closeUndo.ts asksForSessions)
		await setLocalStorage(S.closeUndoAsked, true);
		const has = await browser.permissions.contains(SESSIONS_PERMISSION).catch(() => false);
		if (!has) await answer;
	}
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
