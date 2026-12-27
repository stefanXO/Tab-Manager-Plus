"use strict";

// The worker's side of Undo for closed tabs and windows (helpers/closeUndo.ts):
// it closes them, keeps a record of what closed in storage.session (the only
// writer), and on Undo brings it back. One job after the other: an Undo
// waits for the close before it.

import * as S from "@strings";
import * as browser from 'webextension-polyfill';
import {holdWindow, releaseWindow} from "@background/limitHold";
import {createTab, letBe, sleepTabs} from "@background/asleep";
import {getSetting} from "@helpers/settings";
import {setLocalStorage} from "@helpers/storage";
import {REMOVE_WAIT_MS, CloseRecords, Queue, closeAndNote, closedText, plainChrome, startUndo, undoClose, reopenedFromStore, reopenedToStore, replacedTab} from "@helpers/closeUndo";
import type {CloseRecord, Reopened, UndoBrowser, UndoResult, OpenData, Recent} from "@helpers/closeUndo";

// (an Undo of 800 tabs took 38 s in Firefox)
const jobs = new Queue(5 * 60000);
// What Undos opened again, for the Undos after them (helpers/closeUndo.ts
// Reopened): in storage.session, since the worker may stop between two
// Undos; read and written by the Undo jobs only (one after the other).
async function readReopened() {
	try {
		return reopenedFromStore((await browser.storage.session.get(S.closeUndoReopened))[S.closeUndoReopened], Date.now());
	} catch (e) {
		console.error(e);
		return reopenedFromStore(undefined, Date.now());
	}
}
async function writeReopened(reopened : Reopened) {
	await browser.storage.session.set({ [S.closeUndoReopened]: reopenedToStore(reopened) }).catch((e) => console.error(e));
}
// Edge and some versions of Chrome give a tab a new id when it goes to sleep:
// noted here at once (the new id's old one, the old id's new one), for a close
// or an Undo under way, and with what Undos opened again
const replaced = new Map<number, number>();
const renamed = new Map<number, number>();
function tabReplaced(added : number, removed : number) : Promise<void> {
	replaced.set(added, removed);
	renamed.set(removed, added);
	return jobs.run(async () => {
		const reopened = await readReopened();
		// no Undo to come knows any tab
		if (!reopened.tabs.size && await records.next() === undefined) return;
		replacedTab(reopened, removed, added);
		await writeReopened(reopened);
	}).catch((e) => console.error(e));
}
const records = new CloseRecords({
	get: async () => (await browser.storage.session.get(S.closeUndoRecords))[S.closeUndoRecords],
	set: (list) => browser.storage.session.set({ [S.closeUndoRecords]: list }),
}, () => Date.now());

// Records leave by age also when nothing else changes: an alarm at the
// oldest record's ten minutes, none when none is left (its name apart from
// service_worker.ts's cleanup alarms). Chrome 104 to 110 answer
// alarms.create with nothing, not a promise.
const PRUNE_ALARM = "close_undo_prune";
async function armPrune(when : number | undefined) : Promise<void> {
	try {
		if (when === undefined) await browser.alarms.clear(PRUNE_ALARM);
		else await browser.alarms.create(PRUNE_ALARM, { when: Math.max(when, Date.now()) + 1000 });
	} catch (e) {
		console.error(e);
	}
}

// A tab an Undo found still open (its page asked "Leave site?") that closes
// after all gets a record of its own, which the next page offers
// (CloseRecords.watch); a window that closes with such tabs, one record.
function watchedClosed(made : Promise<CloseRecord | undefined>) : Promise<void> {
	return made.then(async (record) => {
		if (record) await armPrune(await records.next());
	}, (e) => console.error(e));
}
// must stay synchronous (registered at worker start, as the other listeners)
export function setupCloseUndoListeners() {
	browser.alarms.onAlarm.addListener((alarm) => {
		if (alarm.name === PRUNE_ALARM) records.prune().then(armPrune, (e) => console.error(e));
	});
	browser.tabs.onRemoved.addListener((tabId, info) => watchedClosed(records.tabClosed(tabId, info.windowId, info.isWindowClosing)));
	browser.tabs.onReplaced.addListener(tabReplaced);
	browser.windows.onRemoved.addListener((windowId) => watchedClosed(records.windowClosed(windowId)));
}

// Chrome answers windows.remove before the window is gone (its pages may be
// slow to leave, or ask): done when it is. closeAndNote waits REMOVE_WAIT_MS
// at most; the listener goes then too.
function removeWindow(id : number) : Promise<void> {
	return new Promise((done) => {
		const stop = () => {
			clearTimeout(timer);
			browser.windows.onRemoved.removeListener(gone);
		};
		const gone = (windowId : number) => {
			if (windowId !== id) return;
			stop();
			done();
		};
		const timer = setTimeout(stop, REMOVE_WAIT_MS);
		browser.windows.onRemoved.addListener(gone);
		browser.windows.remove(id).catch(() => {
			stop();
			done();
		});
	});
}

// Closes a tab, also one that got a new id since the windows were read. The
// news of that may come a moment after the browser refused the old one.
async function removeTab(id : number) : Promise<void> {
	try {
		await browser.tabs.remove(id);
	} catch (e) {
		if (!renamed.has(id)) await new Promise((r) => setTimeout(r, 100));
		const now = renamed.get(id);
		if (now === undefined) throw e;
		await removeTab(now);
	}
}

// Closes the tabs `ids` (or the window `windowId`). Answers the record's id
// and its notice's text, or nothing when nothing closed. Each close is a
// record of its own, with its own Undo.
export function closeTabs(ids : number[] = [], windowId? : number) : Promise<{ id : number, text : string } | undefined> {
	return jobs.run(async () => {
		let record : CloseRecord | undefined;
		await closeAndNote(ids, windowId, {
			firefox: IS_FIREFOX,
			oneByOne: IS_FIREFOX || !plainChrome((navigator as { userAgentData? : { brands? : { brand : string }[] } }).userAgentData?.brands),
			windows: () => browser.windows.getAll({ populate: true }),
			tabIds: async (id) => (await browser.tabs.query({ windowId: id })).map((t) => t.id!),
			removeWindow,
			removeTab,
			before: (id) => replaced.get(id),
			closed: async () => record && records.closed(record.id, Date.now()),
		}, Date.now(), async (s) => {
			for (const t of s.tabs) letBe(t.id);
			// storage full or failing: the close goes on, without an Undo
			record = await records.add(s).catch((e) => { console.error(e); return undefined; });
		});
		if (record) await armPrune(await records.next());
		return record && { id: record.id, text: closedText(record) };
	});
}

// a page shows the record's note
export function shownClose(id : number) : Promise<unknown> {
	return records.markShown(id);
}

// Undo of record `id`. `byAddress`: the first Undo, which asked for the
// "sessions" permission just now, does not wait for the answer (and the
// question is noted as asked here). Answers what came back, `taken` when
// an Undo had the record already, nothing when it is gone.
export function undoClosedTabs(id : number, byAddress = false) : Promise<UndoResult | { taken : true } | undefined> {
	return jobs.run(async () => {
		const record = await startUndo(records, id, byAddress, () => setLocalStorage(S.closeUndoAsked, true));
		if (record === "taken") return { taken: true as const };
		if (!record) return undefined;
		// from the browser itself: the imported `browser` may have been put
		// together at worker start, before "sessions" was granted (Chrome from
		// about 148 on), and does not get it then until the worker restarts
		const own = globalThis as unknown as { browser? : typeof browser, chrome? : typeof browser };
		const live = (own.browser ?? own.chrome)?.sessions;
		const sessions = live && typeof live.restore === "function" ? live : undefined;
		// the tab limit leaves the windows tabs come back into alone meanwhile
		const held : number[] = [];
		const hold = (id : number | undefined) => {
			if (typeof id !== "number") return;
			holdWindow(id);
			held.push(id);
		};
		const extra = (d : OpenData) => ({
			...(d.url ? { url: d.url } : {}),
			...(IS_FIREFOX && d.cookieStoreId ? { cookieStoreId: d.cookieStoreId } : {}),
		});
		const api : UndoBrowser = {
			firefox: IS_FIREFOX,
			log: (...args) => console.error(...args),
			openWindows: async () => {
				const windows = await browser.windows.getAll({ populate: true });
				for (const w of windows) hold(w.id);
				return windows.map((w) => ({ id: w.id!, activeTabId: (w.tabs || []).find((t) => t.active)?.id, tabIds: (w.tabs || []).map((t) => t.id!) }));
			},
			createTab: async (d) => {
				const tab = await createTab({ windowId: d.windowId, index: d.index, pinned: d.pinned, active: false, ...extra(d) }, !!d.asleep, d.title);
				// back into its tab group, if that is still there (Firefox too:
				// checked in 162; a browser without tabs.group skips it)
				// Firefox looks for the group's window in front unless told
				const group = (browser.tabs as unknown as { group? : (o : object) => Promise<unknown> }).group;
				if (typeof group === "function" && typeof d.groupId === "number" && typeof tab.id === "number") {
					await group.call(browser.tabs, { groupId: d.groupId, tabIds: [tab.id], ...(IS_FIREFOX ? { createProperties: { windowId: d.windowId } } : {}) }).catch(() => {});
				}
				return tab;
			},
			createWindow: async (d) => {
				// Firefox opens the home page in a window made without an
				// address (ext-windows.js), not the New Tab page as in a tab:
				// a blank tab first, the New Tab page in its place below
				const blank = IS_FIREFOX && !d.url;
				const data : browser.Windows.CreateCreateDataType = { incognito: d.incognito, ...extra(d), ...(blank ? { url: "about:blank" } : {}) };
				// an installed app's window ("app") cannot be made: a popup
				// window is the closest
				if (d.type) data.type = "popup";
				for (const key of ["left", "top", "width", "height"] as const) if (typeof d[key] === "number") data[key] = d[key];
				const w = await browser.windows.create(data);
				hold(w.id);
				// its first tab, also where the browser does not list the tabs
				let tabId = (w.tabs || [])[0]?.id;
				if (tabId === undefined && typeof w.id === "number") tabId = (await browser.tabs.query({ windowId: w.id }).catch(() => []))[0]?.id;
				if (blank && typeof w.id === "number" && typeof tabId === "number") {
					const own = await browser.tabs.create({ windowId: w.id, index: 0, ...extra(d) }).catch(() => undefined);
					if (own && typeof own.id === "number") {
						await browser.tabs.remove(tabId).catch(() => {});
						tabId = own.id;
					}
				}
				if (d.pinned && typeof tabId === "number") await browser.tabs.update(tabId, { pinned: true }).catch(() => {});
				return { id: w.id, tabId };
			},
			activate: (tabId) => browser.tabs.update(tabId, { active: true }),
			placeWindow: (windowId, place) => browser.windows.update(windowId, place as browser.Windows.UpdateUpdateInfoType),
			windowTabIds: async (windowId) => (await browser.tabs.query({ windowId })).sort((a, b) => a.index - b.index).map((t) => t.id!),
			moveTab: (tabId, index) => browser.tabs.move(tabId, { index }),
			asleep: await getSetting("restoreAsleep").catch(() => false),
			sleep: sleepTabs,
			before: (tabId) => replaced.get(tabId),
			stillOpen: async (tabs) => {
				await records.watch(record, tabs);
				await armPrune(await records.next());
			},
		};
		if (sessions) {
			api.recentlyClosed = () => sessions.getRecentlyClosed({}) as Promise<Recent[]>;
			// Chrome, Edge and Brave open a window whose tabs are all in tab
			// groups, but answer with an error ("No active tab."): a window
			// that is there now and was not before is the one
			api.restore = async (sessionId) => {
				const before = new Set((await browser.windows.getAll()).map((w) => w.id));
				try {
					return await sessions.restore(sessionId);
				} catch (e) {
					const made = (await browser.windows.getAll()).find((w) => !before.has(w.id));
					if (!made) throw e;
					return { window: made };
				}
			};
		}
		const reopened = await readReopened();
		try {
			return await undoClose(record, api, !byAddress, reopened);
		} finally {
			for (const id of held) releaseWindow(id);
			await writeReopened(reopened);
		}
	});
}
