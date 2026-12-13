"use strict";

// Undo for closing open tabs and windows (Ctrl+Delete, middle click, the
// trash button, a window's close button). The popup notes what it is about to
// close (closeRecord), shows an Undo notice (../popup/moveUndo.ts UndoOffers),
// and on Undo hands the record to the worker, which brings the tabs back.
//
// Two ways back. With the optional "sessions" permission the browser's own
// list of recently closed tabs is used (sessions.restore): a tab comes back
// with its history, in its window and place. Without it, or for a tab that
// list does not have (a private tab, more than the list holds), the address is
// opened again at the old place, and a window that closed is opened again
// with its addresses, where it was.
//
// This is apart from the Undo of saved windows (../popup/pendingDelete.ts):
// that one holds a write back, this one lets the close happen at once and
// reverses it.
// No browser calls in here: the worker passes them in, the tests a fake.
// Unit tested in tests/closeUndo.test.ts.

import { firefoxCanOpen } from "./aboutPages.ts";

export const SESSIONS_PERMISSION = { permissions: ["sessions" as const] };
// how long the worker waits for the answer to the permission question before
// it brings the tabs back without it
export const ANSWER_WAIT_MS = 20000;
// a recently closed entry older than the close by more than this is not ours
const CLOSED_SLACK_MS = 5000;

// ---- what was closed ----

export interface ClosedTab {
	// its id while it was open: a tab noted twice (closed twice before the
	// first close landed) comes back once
	id : number;
	url : string;
	// where it was when it was closed
	windowId : number;
	index : number;
	pinned : boolean;
	// it was its window's active tab
	active : boolean;
	incognito : boolean;
}

// a window that closed with its last tab
export interface ClosedWindow {
	id : number;
	incognito : boolean;
	left? : number;
	top? : number;
	width? : number;
	height? : number;
	state? : string;
}

// one close: everything the popup closed in one go, as it was just before
export interface CloseStep {
	// when (ms)
	at : number;
	tabs : ClosedTab[];
	// the windows that closed whole; their tabs are in `tabs`
	windows : ClosedWindow[];
}

// What one Undo takes back: one close, or several that followed each other
// (their notices join), oldest first
export interface CloseRecord {
	steps : CloseStep[];
}

// the parts of an open tab and window read here
export interface OpenTabLike {
	id? : number;
	url? : string;
	pendingUrl? : string;
	windowId? : number;
	index : number;
	pinned? : boolean;
	active? : boolean;
	incognito? : boolean;
}
export interface OpenWindowLike {
	id? : number;
	incognito? : boolean;
	left? : number;
	top? : number;
	width? : number;
	height? : number;
	state? : string;
	tabs? : OpenTabLike[];
}

// Which of `windows` close whole when the tabs `ids` close: every tab of
// theirs is among them
export function wholeWindows<W extends OpenWindowLike>(ids : ReadonlySet<number>, windows : readonly W[]) : W[] {
	return windows.filter((w) => {
		const tabs = w.tabs || [];
		return tabs.length > 0 && tabs.every((t) => typeof t.id === "number" && ids.has(t.id));
	});
}

// The step for closing `tabs` (open tabs of `windows`, which carry all their
// tabs), taken just before the close. Null when there is nothing to note.
export function closeStep(tabs : readonly OpenTabLike[], windows : readonly OpenWindowLike[], at : number) : CloseStep | null {
	const ids = new Set<number>();
	for (const t of tabs) if (typeof t.id === "number") ids.add(t.id);
	const closed : ClosedTab[] = [];
	const seen = new Set<number>();
	for (const t of tabs) {
		if (typeof t.id !== "number" || typeof t.windowId !== "number" || seen.has(t.id)) continue;
		seen.add(t.id);
		closed.push({
			id: t.id,
			url: t.url || t.pendingUrl || "",
			windowId: t.windowId,
			index: t.index,
			pinned: !!t.pinned,
			active: !!t.active,
			incognito: !!t.incognito,
		});
	}
	if (closed.length === 0) return null;
	const whole : ClosedWindow[] = wholeWindows(ids, windows)
		.filter((w) => typeof w.id === "number" && closed.some((t) => t.windowId === w.id))
		.map((w) => {
			const out : ClosedWindow = { id: w.id!, incognito: !!w.incognito };
			if (typeof w.left === "number") out.left = w.left;
			if (typeof w.top === "number") out.top = w.top;
			if (typeof w.width === "number") out.width = w.width;
			if (typeof w.height === "number") out.height = w.height;
			if (w.state) out.state = w.state;
			return out;
		});
	return { at, tabs: closed, windows: whole };
}

// `step` after `record` (null: the first). Tabs the record already has are
// left out of the step; a step with nothing new adds nothing.
export function joinClose(record : CloseRecord | null, step : CloseStep) : CloseRecord {
	const steps = record ? record.steps : [];
	const known = new Set<number>();
	for (const s of steps) for (const t of s.tabs) known.add(t.id);
	const tabs = step.tabs.filter((t) => !known.has(t.id));
	if (tabs.length === 0) return { steps: [...steps] };
	const windows = step.windows.filter((w) => !steps.some((s) => s.windows.some((o) => o.id === w.id)));
	return { steps: [...steps, { at: step.at, tabs, windows }] };
}

export function closedCounts(record : CloseRecord) : { tabs : number, windows : number } {
	let tabs = 0, windows = 0;
	for (const s of record.steps) {
		tabs += s.tabs.length;
		windows += s.windows.length;
	}
	return { tabs, windows };
}

// the Undo notice's text
export function closedText(record : CloseRecord) : string {
	const { tabs, windows } = closedCounts(record);
	const tabWord = tabs === 1 ? "1 tab" : tabs + " tabs";
	// only whole windows: say so
	const inWindows = record.steps.every((s) => s.tabs.every((t) => s.windows.some((w) => w.id === t.windowId)));
	if (windows > 0 && inWindows) return "Closed " + (windows === 1 ? "a window" : windows + " windows") + " with " + tabWord;
	return "Closed " + tabWord;
}

// the error after an Undo that could not bring every tab back; "" when all came
export function notReopenedText(total : number, failed : number) : string {
	if (failed <= 0) return "";
	if (failed >= total) return total === 1 ? "Could not open the tab again" : "Could not open the tabs again";
	return failed === 1 ? "1 tab could not be opened again" : failed + " tabs could not be opened again";
}

// ---- what closes how ----

// How to close the tabs `ids`: a window all of whose tabs go is closed as a
// window (one entry in the browser's recently closed list, which then brings
// it back whole), the other tabs one by one.
export function closePlan(ids : readonly number[], windows : readonly OpenWindowLike[]) : { windows : number[], tabs : number[] } {
	const set = new Set(ids);
	const whole = wholeWindows(set, windows).filter((w) => typeof w.id === "number");
	const inWhole = new Set<number>();
	for (const w of whole) for (const t of w.tabs || []) inWhole.add(t.id!);
	return { windows: whole.map((w) => w.id!), tabs: ids.filter((id, at) => !inWhole.has(id) && ids.indexOf(id) === at) };
}

// ---- the browser's recently closed list ----

// the parts of sessions.Session read here
export interface RecentTabLike {
	sessionId? : string;
	url? : string;
	index? : number;
	windowId? : number;
}
export interface RecentLike {
	// seconds in Chrome, ms in Firefox
	lastModified? : number;
	tab? : RecentTabLike;
	window? : { sessionId? : string, tabs? : RecentTabLike[] };
}

function modifiedMs(entry : RecentLike) : number | undefined {
	const m = entry.lastModified;
	if (typeof m !== "number" || !(m > 0)) return undefined;
	return m < 1e11 ? m * 1000 : m;
}

export interface RecentMatch {
	// the recently closed entries to restore, in this order (the newest
	// close first: each lands where it was when it closed)
	sessionIds : string[];
	// what the list does not have: opened again by address (reopenPlan)
	rest : CloseRecord;
	// for each restored entry, the tabs of the record it stands for
	covers : ClosedTab[][];
}

// Finds the record's tabs and windows in `recent` (sessions.getRecentlyClosed,
// newest first). A window that closed whole is matched to a window entry with
// the same addresses in the same order; a tab to a tab entry with its address
// (each entry once, the newest first). Entries from before the close are not
// taken.
export function matchRecent(record : CloseRecord, recent : readonly RecentLike[]) : RecentMatch {
	const used = new Set<number>();
	const picks : { at : number, id : string, covers : ClosedTab[] }[] = [];
	const rest : CloseStep[] = [];
	// the newest step first: it finds the newest entries
	for (const step of [...record.steps].reverse()) {
		const fresh = (e : RecentLike) => {
			const m = modifiedMs(e);
			return m === undefined || m >= step.at - CLOSED_SLACK_MS;
		};
		const left : ClosedTab[] = [];
		const leftWindows : ClosedWindow[] = [];
		for (const w of step.windows) {
			const mine = step.tabs.filter((t) => t.windowId === w.id).sort((a, b) => a.index - b.index);
			const urls = JSON.stringify(mine.map((t) => t.url));
			let at = -1;
			// private windows are not in the list
			if (!w.incognito) at = recent.findIndex((e, i) => !used.has(i) && fresh(e) && (
				(!!e.window && !!e.window.sessionId && JSON.stringify((e.window.tabs || []).map((t) => t.url || "")) === urls) ||
				// a window with one tab may be listed as that tab
				(mine.length === 1 && !!e.tab && !!e.tab.sessionId && (e.tab.url || "") === mine[0].url)));
			if (at < 0) {
				left.push(...mine);
				leftWindows.push(w);
				continue;
			}
			used.add(at);
			const e = recent[at];
			picks.push({ at, id: (e.window ? e.window.sessionId : e.tab!.sessionId)!, covers: mine });
		}
		for (const t of step.tabs) {
			if (step.windows.some((w) => w.id === t.windowId)) continue;
			let at = -1;
			if (!t.incognito) {
				const fits = (e : RecentLike, i : number) => !used.has(i) && fresh(e) && !!e.tab && !!e.tab.sessionId && (e.tab.url || "") === t.url;
				// the entry at the same place first (the same address twice)
				at = recent.findIndex((e, i) => fits(e, i) && e.tab!.index === t.index);
				if (at < 0) at = recent.findIndex(fits);
			}
			if (at < 0) {
				left.push(t);
				continue;
			}
			used.add(at);
			picks.push({ at, id: recent[at].tab!.sessionId!, covers: [t] });
		}
		if (left.length) rest.unshift({ at: step.at, tabs: left, windows: leftWindows });
	}
	picks.sort((a, b) => a.at - b.at);
	return { sessionIds: picks.map((p) => p.id), covers: picks.map((p) => p.covers), rest: { steps: rest } };
}

// ---- opening the addresses again ----

export interface ReopenTab {
	// none: a new tab (no address, or one Firefox refuses to open)
	url? : string;
	pinned : boolean;
	active : boolean;
	index : number;
}
export type ReopenAction =
	// tabs into a window that is still open, in this order, each at its index
	| { kind : "tabs", windowId : number, tabs : ReopenTab[] }
	// a window that closed, opened again with its tabs (in order)
	| { kind : "window", window : ClosedWindow, tabs : ReopenTab[] };

function reopenTab(t : ClosedTab, firefox : boolean) : ReopenTab {
	const out : ReopenTab = { pinned: t.pinned, active: t.active, index: t.index };
	if (t.url && (!firefox || firefoxCanOpen(t.url))) out.url = t.url;
	return out;
}

// What to open, in order, to take `record` back by address. The newest close
// first; within one close the tabs from left to right, so each index is right
// when its turn comes. `open`: the ids of the windows open now; tabs of a
// window that is gone (without having closed whole in this record: closed
// since, by other means) open in a new window.
export function reopenPlan(record : CloseRecord, open : ReadonlySet<number>, firefox : boolean) : ReopenAction[] {
	const actions : ReopenAction[] = [];
	for (const step of [...record.steps].reverse()) {
		const byWindow = new Map<number, ClosedTab[]>();
		for (const t of step.tabs) {
			const list = byWindow.get(t.windowId) || [];
			list.push(t);
			byWindow.set(t.windowId, list);
		}
		for (const [windowId, list] of byWindow) {
			const tabs = [...list].sort((a, b) => a.index - b.index).map((t) => reopenTab(t, firefox));
			const closed = step.windows.find((w) => w.id === windowId);
			if (!closed && open.has(windowId)) actions.push({ kind: "tabs", windowId, tabs });
			else actions.push({ kind: "window", window: closed || { id: windowId, incognito: list.some((t) => t.incognito) }, tabs });
		}
	}
	return actions;
}

// ---- doing it (the worker) ----

export interface MadeTab {
	id? : number;
	windowId? : number;
}
// the browser calls the Undo needs; every one may reject
export interface CloseUndoBrowser {
	// sessions.getRecentlyClosed / sessions.restore: left out without the permission
	recentlyClosed? : () => Promise<RecentLike[]>;
	restore? : (sessionId : string) => Promise<{ tab? : MadeTab, window? : { id? : number, tabs? : MadeTab[] } } | void>;
	// the ids of the open windows, and each one's active tab
	openWindows() : Promise<{ id : number, activeTabId? : number }[]>;
	createTab(data : { windowId : number, index : number, url? : string, pinned : boolean, active : boolean }) : Promise<MadeTab | void>;
	// a new window with the first tab; resolves with its id and that tab's
	createWindow(data : { url? : string, incognito : boolean, left? : number, top? : number, width? : number, height? : number }) : Promise<{ id? : number, tabId? : number } | void>;
	updateTab(tabId : number, data : { pinned? : boolean, active? : boolean }) : Promise<unknown>;
	setWindowState(windowId : number, state : string) : Promise<unknown>;
	firefox : boolean;
	log?(...args : unknown[]) : void;
}

export interface CloseUndoResult {
	total : number;
	// how many came back through the browser's recently closed list
	restored : number;
	// how many were opened again by address
	reopened : number;
	failed : number;
}

// Takes `record` back: through the recently closed list where the browser
// has the tab (and the calls are given), by address otherwise. A step that
// fails is logged and counted; the rest still comes back. In a window that
// stayed open, the tab that is active afterwards is the one that was closed
// while active, else the one that was active before the Undo.
export async function undoClose(record : CloseRecord, api : CloseUndoBrowser) : Promise<CloseUndoResult> {
	const log = api.log || (() => {});
	const result : CloseUndoResult = { total: closedCounts(record).tabs, restored: 0, reopened: 0, failed: 0 };
	let before : { id : number, activeTabId? : number }[] = [];
	let open : Set<number>;
	try {
		before = await api.openWindows();
		open = new Set(before.map((w) => w.id));
	} catch (e) {
		log(e);
		// not known which windows are open: a window that did not close
		// whole in this record is taken to be (a tab for a window that is
		// gone then fails and is counted, instead of every tab getting a
		// window of its own)
		open = new Set();
		for (const s of record.steps) for (const t of s.tabs) if (!s.windows.some((w) => w.id === t.windowId)) open.add(t.windowId);
	}
	// in a window that stayed open: the tab to make active at the end
	const activate = new Map<number, number>();
	for (const w of before) if (typeof w.activeTabId === "number") activate.set(w.id, w.activeTabId);
	const wasActive = (t : { active : boolean }, windowId : number | undefined, tabId : number | undefined) => {
		if (t.active && typeof windowId === "number" && typeof tabId === "number" && open.has(windowId)) activate.set(windowId, tabId);
	};

	let rest = record;
	if (api.recentlyClosed && api.restore) {
		let recent : RecentLike[] = [];
		try {
			recent = await api.recentlyClosed();
		} catch (e) {
			log(e);
		}
		const match = matchRecent(record, recent);
		// what a failed restore leaves for the address way, by step
		const again = new Map<CloseStep, ClosedTab[]>();
		for (let i = 0; i < match.sessionIds.length; i++) {
			const covers = match.covers[i];
			try {
				const made = await api.restore(match.sessionIds[i]);
				result.restored += covers.length;
				const tab = made && made.tab;
				if (tab && covers.length === 1) wasActive(covers[0], tab.windowId, tab.id);
			} catch (e) {
				log(e);
				// by address after all, in the step it was closed in
				const at = record.steps.find((s) => s.tabs.includes(covers[0]));
				if (at) again.set(at, [...(again.get(at) || []), ...covers]);
			}
		}
		// the steps keep their order (the newest is reopened first), each
		// with what the list lacked and what it failed to restore
		const steps : CloseStep[] = [];
		for (const s of record.steps) {
			const lacked = match.rest.steps.find((r) => r.at === s.at && r.tabs.every((t) => s.tabs.includes(t)));
			const tabs = s.tabs.filter((t) => (lacked && lacked.tabs.includes(t)) || (again.get(s) || []).includes(t));
			if (tabs.length) steps.push({ at: s.at, tabs, windows: s.windows.filter((w) => tabs.some((t) => t.windowId === w.id)) });
		}
		rest = { steps };
	}

	for (const action of reopenPlan(rest, open, api.firefox)) {
		if (action.kind === "tabs") {
			for (const t of action.tabs) {
				try {
					const made = await api.createTab({ windowId: action.windowId, index: t.index, url: t.url, pinned: t.pinned, active: false });
					result.reopened++;
					if (made) wasActive(t, action.windowId, made.id);
				} catch (e) {
					log(e);
					result.failed++;
				}
			}
			continue;
		}
		const [first, ...others] = action.tabs;
		const w = action.window;
		let made : { id? : number, tabId? : number } | void;
		try {
			made = await api.createWindow({ url: first.url, incognito: w.incognito, left: w.left, top: w.top, width: w.width, height: w.height });
		} catch (e) {
			log(e);
			// the browser refuses a place that is off the screens by now (a
			// monitor unplugged since): then wherever it puts a new window
			try {
				made = await api.createWindow({ url: first.url, incognito: w.incognito });
			} catch (e2) {
				log(e2);
			}
		}
		if (!made || typeof made.id !== "number") {
			result.failed += action.tabs.length;
			continue;
		}
		result.reopened++;
		const windowId = made.id;
		let active = first.active ? made.tabId : undefined;
		try {
			if (first.pinned && typeof made.tabId === "number") await api.updateTab(made.tabId, { pinned: true });
		} catch (e) {
			log(e);
		}
		for (let i = 0; i < others.length; i++) {
			const t = others[i];
			try {
				const tab = await api.createTab({ windowId, index: i + 1, url: t.url, pinned: t.pinned, active: false });
				result.reopened++;
				if (t.active && tab && typeof tab.id === "number") active = tab.id;
			} catch (e) {
				log(e);
				result.failed++;
			}
		}
		try {
			if (typeof active === "number" && active !== made.tabId) await api.updateTab(active, { active: true });
			if (w.state && w.state !== "normal") await api.setWindowState(windowId, w.state);
		} catch (e) {
			log(e);
		}
	}

	// the windows that stayed open and got tabs back
	const touched = new Set<number>();
	for (const s of record.steps) for (const t of s.tabs) if (open.has(t.windowId) && !s.windows.some((w) => w.id === t.windowId)) touched.add(t.windowId);
	for (const [windowId, tabId] of activate) {
		if (!touched.has(windowId)) continue;
		try {
			await api.updateTab(tabId, { active: true });
		} catch (e) {
			log(e);
		}
	}
	return result;
}

// ---- the permission question ----

// Whether the Undo asks for the "sessions" permission first: it is not
// granted, and the question was never asked before (it is asked once; a no
// stands, and the tabs come back by address from then on).
export function asksForSessions(granted : boolean, asked : boolean) : boolean {
	return !granted && !asked;
}
