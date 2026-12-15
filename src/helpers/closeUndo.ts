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

// A close whose Tab Manager Plus page went with it (its window, its own
// tab), kept in storage.session so the next page that opens offers its Undo
// while it would still have shown
export interface PendingClose {
	record : CloseRecord;
	// until when (ms)
	until : number;
}

// The kept closes in storage.session (a list; an older value may be one
// record) that would still show at `now`, oldest first
export function livePending(value : unknown, now = Date.now()) : PendingClose[] {
	const list = Array.isArray(value) ? value : value ? [value] : [];
	return list.filter((p) : p is PendingClose => !!p && typeof p === "object" && typeof p.until === "number" && p.until > now &&
		!!p.record && Array.isArray(p.record.steps) && p.record.steps.length > 0);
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
			// a tab still loading: where it is going
			url: t.pendingUrl || t.url || "",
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
// it back whole), the other tabs one by one, in each window from the right:
// no tab moves before it closes, so the list holds each one at the place
// noted for it (closeStep), and two tabs with the same address are told
// apart by it. Tabs the windows do not list close last, in the order given.
export function closePlan(ids : readonly number[], windows : readonly OpenWindowLike[]) : { windows : number[], tabs : number[] } {
	const set = new Set(ids);
	const whole = wholeWindows(set, windows).filter((w) => typeof w.id === "number");
	const inWhole = new Set<number>();
	for (const w of whole) for (const t of w.tabs || []) inWhole.add(t.id!);
	const place = new Map<number, [number, number]>();
	windows.forEach((w, wi) => { for (const t of w.tabs || []) if (typeof t.id === "number") place.set(t.id, [wi, t.index]); });
	const tabs = ids.filter((id, at) => !inWhole.has(id) && ids.indexOf(id) === at);
	const known = tabs.filter((id) => place.has(id)).sort((a, b) => {
		const [wa, ia] = place.get(a)!, [wb, ib] = place.get(b)!;
		return wa - wb || ib - ia;
	});
	return { windows: whole.map((w) => w.id!), tabs: [...known, ...tabs.filter((id) => !place.has(id))] };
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
	// what the list does not have: opened again by address (undoClose)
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
		// Of the entries that fit, the one closed nearest to this close's time
		// (a tab with the same address closed since, by other means, is
		// newer); `place` first where given; then the list's order (newest
		// first). An entry without a time counts as on time.
		const best = (fits : (e : RecentLike, i : number) => boolean, place? : (e : RecentLike) => boolean) : number => {
			let at = -1, key : number[] = [];
			recent.forEach((e, i) => {
				if (used.has(i) || !fresh(e) || !fits(e, i)) return;
				const m = modifiedMs(e);
				const k = [place && !place(e) ? 1 : 0, m === undefined ? 0 : Math.abs(m - step.at)];
				if (at < 0 || k[0] < key[0] || (k[0] === key[0] && k[1] < key[1])) {
					at = i;
					key = k;
				}
			});
			return at;
		};
		const left : ClosedTab[] = [];
		const leftWindows : ClosedWindow[] = [];
		for (const w of step.windows) {
			const mine = step.tabs.filter((t) => t.windowId === w.id).sort((a, b) => a.index - b.index);
			const urls = JSON.stringify(mine.map((t) => t.url));
			let at = -1;
			// private windows are not in the list
			if (!w.incognito) at = best((e) =>
				(!!e.window && !!e.window.sessionId && JSON.stringify((e.window.tabs || []).map((t) => t.url || "")) === urls) ||
				// a window with one tab may be listed as that tab
				(mine.length === 1 && !!e.tab && !!e.tab.sessionId && (e.tab.url || "") === mine[0].url));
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
				// from the same window, where the browser says which (Chrome
				// lists closed tabs with windowId 0)
				const fits = (e : RecentLike) => !!e.tab && !!e.tab.sessionId && (e.tab.url || "") === t.url &&
					(typeof e.tab.windowId !== "number" || e.tab.windowId <= 0 || e.tab.windowId === t.windowId);
				// the entry at the same place first; with the same address twice
				// in this close only that one (the tabs close from the right,
				// so the place is exact). The same address at the same place in
				// another window too: only an entry that names this window
				// (Firefox; Chrome names none). No guess: by address otherwise.
				const twice = step.tabs.some((o) => o !== t && o.url === t.url);
				const sameSpot = step.tabs.some((o) => o !== t && o.url === t.url && o.index === t.index && o.windowId !== t.windowId);
				const place = (e : RecentLike) => e.tab!.index === t.index;
				const named = (e : RecentLike) => typeof e.tab!.windowId === "number" && e.tab!.windowId > 0;
				at = best(sameSpot ? (e) => fits(e) && place(e) && named(e) : twice ? (e) => fits(e) && place(e) : fits, place);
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

// ---- doing it (the worker) ----

interface ReopenTab {
	// none: a new tab (no address, or one Firefox refuses to open)
	url? : string;
	pinned : boolean;
	active : boolean;
	index : number;
}

function reopenTab(t : ClosedTab, firefox : boolean) : ReopenTab {
	const out : ReopenTab = { pinned: t.pinned, active: t.active, index: t.index };
	if (t.url && (!firefox || firefoxCanOpen(t.url))) out.url = t.url;
	return out;
}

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
	moveTab(tabId : number, windowId : number, index : number) : Promise<unknown>;
	setWindowState(windowId : number, state : string) : Promise<unknown>;
	// a window's old place and size (left out: the browser's)
	placeWindow(windowId : number, place : { left? : number, top? : number, width? : number, height? : number }) : Promise<unknown>;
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
// has the tab (and the calls are given), by address otherwise. One close
// after the other, the newest first, so each finds the windows as they were
// right after it: a window it closed is open again (with a new id) for the
// closes before it. Within one close the list's entries come back newest
// first (each lands where the browser had it), the addresses from left to
// right at their old places; when one close came back both ways, its tabs
// are moved to their old places at the end. A step that fails is logged and
// counted; the rest still comes back. In a window that got tabs back, the tab
// that is active afterwards is the one that was closed while active, else
// the one that was active before the Undo.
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
	// the window a tab goes back into: its own, or the one that stands for it now
	const remap = new Map<number, number>();
	const into = (windowId : number) : number | undefined => remap.has(windowId) ? remap.get(windowId) : open.has(windowId) ? windowId : undefined;
	// the windows that got tabs back, and the tab to make active in each at the end
	const touched = new Set<number>();
	const activate = new Map<number, number>();
	for (const w of before) if (typeof w.activeTabId === "number") activate.set(w.id, w.activeTabId);

	// a window opened again by address with `tabs` (its old ones, in order)
	const reopenWindow = async (w : ClosedWindow, tabs : ClosedTab[]) => {
		const [first, ...others] = tabs.map((t) => reopenTab(t, api.firefox));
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
			result.failed += tabs.length;
			return;
		}
		result.reopened++;
		const windowId = made.id;
		remap.set(w.id, windowId);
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
	};

	let match : RecentMatch | null = null;
	if (api.recentlyClosed && api.restore) {
		let recent : RecentLike[] = [];
		try {
			recent = await api.recentlyClosed();
		} catch (e) {
			log(e);
		}
		match = matchRecent(record, recent);
	}

	for (const step of [...record.steps].reverse()) {
		// The windows it closed. One that is open after all (a tab came in
		// before the close, so the worker closed the noted tabs one by one)
		// gets its tabs back like any open window, not a copy of itself.
		const closed = step.windows.filter((w) => !before.some((o) => o.id === w.id));
		const whole = (windowId : number) => closed.some((w) => w.id === windowId);
		// this close's entries in the list, in the list's order (the newest first)
		const picks = match ? match.covers.map((covers, i) => ({ id: match!.sessionIds[i], covers })).filter((p) => step.tabs.includes(p.covers[0])) : [];

		for (const w of closed) {
			const mine = step.tabs.filter((t) => t.windowId === w.id).sort((a, b) => a.index - b.index);
			const pick = picks.find((p) => p.covers[0].windowId === w.id);
			if (pick) {
				try {
					const made = await api.restore!(pick.id);
					result.restored += pick.covers.length;
					const id = made ? (made.window ? made.window.id : made.tab ? made.tab.windowId : undefined) : undefined;
					if (typeof id === "number") {
						remap.set(w.id, id);
						// a window of one tab comes back as that tab (Chrome), in
						// a new window wherever the browser puts it: its place
						if (made && !made.window) {
							try {
								const place = { left: w.left, top: w.top, width: w.width, height: w.height };
								if (Object.values(place).some((v) => typeof v === "number")) await api.placeWindow(id, place);
								if (w.state && w.state !== "normal") await api.setWindowState(id, w.state);
							} catch (e) {
								log(e);
							}
						}
					}
					continue;
				} catch (e) {
					log(e);
				}
			}
			await reopenWindow(w, mine);
		}

		// its tabs from windows that stayed open
		const placed : { t : ClosedTab, id? : number, windowId? : number }[] = [];
		const viaList = new Set<ClosedTab>();
		for (const pick of picks) {
			const t = pick.covers[0];
			if (whole(t.windowId)) continue;
			try {
				const made = await api.restore!(pick.id);
				result.restored++;
				viaList.add(t);
				const tab = made && made.tab;
				// its window is gone: the window it came back in stands for it
				// (the window's other tabs are moved into it below)
				if (into(t.windowId) === undefined && tab && typeof tab.windowId === "number") remap.set(t.windowId, tab.windowId);
				placed.push({ t, id: tab ? tab.id : undefined, windowId: tab ? tab.windowId : undefined });
			} catch (e) {
				// by address after all
				log(e);
			}
		}
		const byAddress = step.tabs.filter((t) => !whole(t.windowId) && !viaList.has(t)).sort((a, b) => a.windowId - b.windowId || a.index - b.index);
		for (const t of byAddress) {
			const windowId = into(t.windowId);
			if (windowId === undefined) {
				// its window is gone (closed since by other means): a new one,
				// which the window's other tabs then go into
				await reopenWindow({ id: t.windowId, incognito: t.incognito }, [t]);
				continue;
			}
			try {
				const made = await api.createTab({ windowId, index: t.index, url: reopenTab(t, api.firefox).url, pinned: t.pinned, active: false });
				result.reopened++;
				placed.push({ t, id: made ? made.id : undefined, windowId });
			} catch (e) {
				log(e);
				result.failed++;
			}
		}
		// back both ways, or the list put a tab elsewhere (its window came
		// back with a new id): each to its old place, from left to right
		const elsewhere = placed.some((p) => viaList.has(p.t) && into(p.t.windowId) !== undefined && p.windowId !== into(p.t.windowId));
		if (viaList.size > 0 && (byAddress.length > 0 || elsewhere)) {
			for (const p of [...placed].sort((a, b) => a.t.index - b.t.index)) {
				const windowId = into(p.t.windowId);
				if (windowId === undefined || typeof p.id !== "number") continue;
				try {
					await api.moveTab(p.id, windowId, p.t.index);
					p.windowId = windowId;
				} catch (e) {
					log(e);
				}
			}
		}
		for (const p of placed) {
			const windowId = into(p.t.windowId);
			if (windowId === undefined) continue;
			touched.add(windowId);
			// the older close comes later, so its active tab wins
			if (p.t.active && typeof p.id === "number" && p.windowId === windowId) activate.set(windowId, p.id);
		}
	}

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
