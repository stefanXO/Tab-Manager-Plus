"use strict";

// Undo for closing open tabs and windows (Ctrl+Delete, middle click, the
// trash button, a window's close button). The worker notes what it
// is about to close (a record in storage.session, which only it writes) and
// answers with the record's id; the popup shows the Undo notice, and Undo
// sends the id back. A page that opens shows the records still alive: a close
// that took its page along (its window, the toolbar popup) keeps its Undo.
//
// Two ways back. With the optional "sessions" permission the browser's own
// list of recently closed tabs (sessions.restore): a tab comes back with its
// history. Otherwise, and for what that list does not have, the address opens
// again at its old place, and a window that closed opens again where it was.
//
// Apart from the Undo of saved windows (../popup/pendingDelete.ts).
// No browser calls in here: the worker passes them in, the tests a fake.
// Unit tested in tests/closeUndo.test.ts.

import { firefoxCanOpen, firefoxNewTab } from "./aboutPages.ts";
import { savedGroups } from "./tabGroups.ts";
import type { TabGroup, SavedTabGroup } from "./tabGroups.ts";

export const SESSIONS_PERMISSION = { permissions: ["sessions" as const] };
// a recently closed entry older than the close by more than this is not ours
const CLOSED_SLACK_MS = 5000;
// how long a record stays for a page that did not show its notice
export const KEEP_MS = 30000;

// ---- what was closed ----

export interface ClosedTab {
	// its id: still open at Undo (its page said "Stay"), it is left alone
	id : number;
	url : string;
	windowId : number;
	// its place when it closed
	index : number;
	pinned : boolean;
	active : boolean;
	incognito : boolean;
	// Firefox container; tab group
	cookieStoreId? : string;
	groupId? : number;
}
// a window that closed with its tabs
export interface ClosedWindow {
	id : number;
	incognito : boolean;
	left? : number;
	top? : number;
	width? : number;
	height? : number;
	state? : string;
	type? : string;
	// its tabs were closed, not the window (CloseBrowser.oneByOne): it goes
	// with the last one, or stays (Firefox, browser.tabs.closeWindowWithLastTab
	// off)
	byTabs? : boolean;
}
// one close, as it was just before
export interface CloseStep {
	at : number;
	// when all of it had closed; left out when a remove did not come back
	done? : number;
	tabs : ClosedTab[];
	windows : ClosedWindow[];
	// the tab ids of each window it closed tabs of, in their order: where
	// each tab goes back, also when other closes came back before it
	orders? : number[][];
	// the tab groups its tabs were in (their groupId): name, color, collapsed.
	// Only while the popup shows tab groups
	groups? : SavedTabGroup[];
}
// what one Undo takes back: one close (undoClose also takes several steps,
// oldest first)
export interface CloseRecord {
	id : number;
	steps : CloseStep[];
	// until when a page that did not show it may still offer it (ms)
	until : number;
	// a page showed its note
	shown? : boolean;
}

// the parts of an open tab and window read here
export interface OpenTab {
	id? : number;
	url? : string;
	pendingUrl? : string;
	windowId? : number;
	index : number;
	pinned? : boolean;
	active? : boolean;
	incognito? : boolean;
	// Firefox: hidden by an add-on
	hidden? : boolean;
	cookieStoreId? : string;
	groupId? : number;
}
export interface OpenWindow {
	id? : number;
	incognito? : boolean;
	left? : number;
	top? : number;
	width? : number;
	height? : number;
	state? : string;
	type? : string;
	tabs? : OpenTab[];
}

// The step for closing `tabs` of `windows` (which carry all their tabs): a
// window all of whose tabs go closes whole. Null when there is nothing.
// `groups`: the open tab groups, to note the ones the tabs are in.
export function closeStep(tabs : readonly OpenTab[], windows : readonly OpenWindow[], at : number, groups? : ReadonlyMap<number, SavedTabGroup>) : CloseStep | null {
	const ids = new Set(tabs.map((t) => t.id).filter((id) => typeof id === "number"));
	const closed : ClosedTab[] = [];
	const seen = new Set<number>();
	for (const t of tabs) {
		if (typeof t.id !== "number" || typeof t.windowId !== "number" || seen.has(t.id)) continue;
		seen.add(t.id);
		closed.push({
			// a tab still loading: where it is going
			id: t.id,
			url: t.pendingUrl || t.url || "",
			windowId: t.windowId, index: t.index, pinned: !!t.pinned, active: !!t.active, incognito: !!t.incognito,
			...(t.cookieStoreId ? { cookieStoreId: t.cookieStoreId } : {}),
			...(typeof t.groupId === "number" && t.groupId >= 0 ? { groupId: t.groupId } : {}),
		});
	}
	if (closed.length === 0) return null;
	const orders = [...new Set(closed.map((t) => t.windowId))].map((id) =>
		[...(windows.find((w) => w.id === id)?.tabs || [])].sort((a, b) => a.index - b.index).map((t) => t.id).filter((x) : x is number => typeof x === "number"))
		.filter((o) => o.length > 0);
	const windowsClosed = windows
		.filter((w) => typeof w.id === "number" && (w.tabs || []).length > 0 && (w.tabs || []).every((t) => ids.has(t.id)))
		.map((w) => {
			const out : ClosedWindow = { id: w.id!, incognito: !!w.incognito };
			for (const key of ["left", "top", "width", "height"] as const) if (typeof w[key] === "number") out[key] = w[key];
			if (w.state) out.state = w.state;
			if (w.type && w.type !== "normal") out.type = w.type;
			return out;
		});
	const inGroups = groups ? savedGroups(closed, groups) : [];
	return { at, tabs: closed, windows: windowsClosed, ...(orders.length ? { orders } : {}), ...(inGroups.length ? { groups: inGroups } : {}) };
}

// the notice's text
export function closedText(record : { steps : CloseStep[] }) : string {
	let tabs = 0, windows = 0;
	for (const s of record.steps) {
		tabs += s.tabs.length;
		windows += s.windows.filter((w) => !w.byTabs).length;
	}
	const tabWord = tabs === 1 ? "1 tab" : tabs + " tabs";
	const onlyWindows = record.steps.every((s) => s.tabs.every((t) => s.windows.some((w) => w.id === t.windowId && !w.byTabs)));
	if (windows > 0 && onlyWindows) return "Closed " + (windows === 1 ? "a window" : windows + " windows") + " with " + tabWord;
	return "Closed " + tabWord;
}

// what an Undo says that found all its tabs still open (their page asks
// "Leave site?", or the answer was Stay)
export const STILL_OPEN_TEXT = "Nothing to bring back: still open";

// the error after an Undo that could not bring every tab back; "" when all came
export function notReopenedText(total : number, failed : number) : string {
	if (failed <= 0) return "";
	if (failed >= total) return total === 1 ? "Could not open the tab again" : "Could not open the tabs again";
	return failed === 1 ? "1 tab could not be opened again" : failed + " tabs could not be opened again";
}

// ---- closing (the worker) ----

// Whether the browser is Chrome (or Chromium) itself, by the names it gives
// (navigator.userAgentData.brands, one of them made up: "Not A(Brand").
// Edge and Opera ask before a window closes that has pinned or several tabs.
export function plainChrome(brands : readonly { brand : string }[] | undefined) : boolean {
	return !!brands?.length && brands.every((b) => /chrom(e|ium)/i.test(b.brand) || /not[^a-z]*a[^a-z]*brand/i.test(b.brand));
}

export interface CloseBrowser {
	firefox? : boolean;
	// selected tabs that are a whole window close one by one, not as a window
	oneByOne? : boolean;
	windows() : Promise<OpenWindow[]>;
	// the open tab groups by id (none when the popup does not show them)
	groups?() : Promise<ReadonlyMap<number, SavedTabGroup>>;
	// the ids of a window's tabs now
	tabIds(windowId : number) : Promise<number[]>;
	removeWindow(id : number) : Promise<unknown>;
	removeTab(id : number) : Promise<unknown>;
	// every remove came back
	closed?() : Promise<unknown>;
}

// Closes the tabs `ids` (or the window `windowId` with all its tabs) and
// returns the step it noted, or null. `keep` gets the step before the close:
// a close that takes the asking page along still has its Undo; when keeping
// fails, the close goes on without one. A remove that does not settle (a
// page asking "Leave?") is waited for REMOVE_WAIT_MS at most, so it holds up
// no close or Undo after it; whether a tab really closed is seen at Undo.
export async function closeAndNote(ids : readonly number[], windowId : number | undefined, api : CloseBrowser, at : number, keep : (step : CloseStep) => Promise<unknown>) : Promise<CloseStep | null> {
	const [all, groups] = await Promise.all([api.windows(), api.groups?.().catch(() => undefined)]);
	// Firefox View is a hidden tab Firefox makes itself: it goes with its
	// window, but no Undo brings it back, nor is it in the browser's list
	const windows = !api.firefox ? all : all.map((w) => ({ ...w, tabs: (w.tabs || []).filter((t) => !(t.hidden && t.url?.startsWith("about:firefoxview"))) }));
	const target = all.find((w) => w.id === windowId);
	const want = new Set(target ? (target.tabs || []).map((t) => t.id) : ids);
	const tabs = all.flatMap((w) => w.tabs || []).filter((t) => want.has(t.id));
	// Firefox closes a window with its last tab that is not hidden: the hidden
	// ones go along, so they are in the Undo
	if (api.firefox) for (const w of all) {
		const shown = (w.tabs || []).filter((t) => !t.hidden);
		if (shown.length && shown.every((t) => want.has(t.id))) for (const t of w.tabs!) want.add(t.id);
	}
	const noted = windows.flatMap((w) => w.tabs || []).filter((t) => want.has(t.id));
	const step = closeStep(noted, windows, at, groups);
	if (!step) {
		for (const t of tabs) await settle(api.removeTab(t.id!));
		return null;
	}
	// A whole window closes as a window (one entry in the recently closed
	// list), unless a tab came into it since it was read (not in the Undo):
	// then the noted tabs one by one, and the new tab stays. Also for a
	// window's close button. Such a window is not noted as closed (the note
	// says tabs); one whose new tab comes while the note is kept still closes
	// tab by tab.
	const gained = async (id : number) => (await api.tabIds(id).catch(() => [] as number[])).some((t) => !want.has(t));
	const stays = new Set<number>();
	for (const w of step.windows) if (await gained(w.id)) stays.add(w.id);
	if (stays.size) step.windows = step.windows.filter((w) => !stays.has(w.id));
	// Firefox: whether a window closes with its last tab is the user's setting,
	// which no extension can read. Edge, Opera: windows.remove may bring up
	// their own question and leave the window. There only the window's own
	// button closes it as a window.
	if (api.oneByOne && !target) for (const w of step.windows) w.byTabs = true;
	await keep(step).catch(() => {});
	const whole = new Set<number>();
	let back = true;
	for (const w of step.windows) {
		if (w.byTabs || await gained(w.id)) continue;
		whole.add(w.id);
		back = await settle(api.removeWindow(w.id)) && back;
	}
	for (const t of tabs) if (!whole.has(t.windowId!)) back = await settle(api.removeTab(t.id!)) && back;
	if (back) await api.closed?.().catch(() => {});
	return step;
}
export const REMOVE_WAIT_MS = 2000;
// false when `p` took longer
function settle(p : Promise<unknown>) : Promise<boolean> {
	let timer : ReturnType<typeof setTimeout> | undefined;
	return Promise.race([p.then(() => true, () => true), new Promise<boolean>((r) => { timer = setTimeout(() => r(false), REMOVE_WAIT_MS); })]).finally(() => clearTimeout(timer));
}

// One job after the other (closes and Undos: an Undo waits for the close
// before it). One that takes longer than `limit` (a browser call that never
// answers) goes on, but the next does not wait for it any more.
export class Queue {
	private last : Promise<unknown> = Promise.resolve();
	private readonly limit : number | undefined;
	constructor(limit? : number) {
		this.limit = limit;
	}
	run<T>(job : () => Promise<T>) : Promise<T> {
		const run = this.last.then(() => {
			const made = job();
			if (this.limit !== undefined) {
				const timer = setTimeout(free, this.limit);
				made.catch(() => {}).finally(() => clearTimeout(timer));
			}
			return made;
		});
		let free = () => {};
		const late = new Promise<void>((r) => { free = r; });
		this.last = Promise.race([run.catch(() => {}), late]);
		return run;
	}
}

// The records, kept in storage.session, changed one after the other. Next
// to them, for each record an Undo took, its id and when (no addresses), so
// a second Undo of it is told apart also after the worker restarted; and
// the tabs an Undo found still open (WatchedTab).
export interface RecordStorage {
	get() : Promise<unknown>;
	set(records : (CloseRecord | TakenRecord | WatchedTab)[]) : Promise<unknown>;
}
export interface TakenRecord {
	id : number;
	taken : number;
}
// A noted tab an Undo found still open: its page may be asking "Leave
// site?" (its window, closed whole, waits for the answer with all its tabs;
// measured in Chrome 154 and Firefox 162). If it closes
// within WATCH_MS of the Undo (Leave), it gets a record of its own, which the
// next page offers; the tabs of a window the close noted get one record, with
// the window. The browser does not say when the answer was Stay: hence the
// short time, and a tab of such a window closing without it ends the watch.
// In storage, so a worker that stopped meanwhile still knows them.
export interface WatchedTab {
	watch : ClosedTab;
	until : number;
	// the window its close noted as closed, and that close's tab orders
	window? : ClosedWindow;
	orders? : number[][];
	// the tab group it was in, as its close noted it
	group? : SavedTabGroup;
	// the window it is closing with (tabs.onRemoved comes before
	// windows.onRemoved)
	closingIn? : number;
}
interface RecordState {
	list : CloseRecord[];
	taken : TakenRecord[];
	watched : WatchedTab[];
	// nothing to write
	unchanged? : boolean;
}
// Records leave by Undo, or by age: PRUNE_MS after their last close, or more
// than PRUNE_COUNT of them (the oldest go).
export const PRUNE_MS = 10 * 60000;
const PRUNE_COUNT = 10;
export const WATCH_MS = 60000;
export class CloseRecords {
	private readonly queue = new Queue();
	private readonly storage : RecordStorage;
	private readonly now : () => number;
	// the last id given: ids never repeat
	private last = 0;
	// whether tabs may be watched (true until the storage was read once), so
	// that not every tab closed in the browser reads it
	private watching = true;
	private adding = 0;
	constructor(storage : RecordStorage, now : () => number) {
		this.storage = storage;
		this.now = now;
	}
	// the records another page may still offer, oldest first
	async live() : Promise<CloseRecord[]> {
		return liveRecords(await this.storage.get(), this.now());
	}
	// `step` as a new record: each close has its own, and its own Undo
	add(step : CloseStep) : Promise<CloseRecord> {
		return this.change((s) => {
			// closed again from here: this close's record stands for them
			s.watched = s.watched.filter((w) => !step.tabs.some((t) => t.id === w.watch.id));
			return this.newRecord(s, step);
		});
	}
	private newRecord(s : RecordState, step : CloseStep) : CloseRecord {
		this.last = Math.max(this.now(), this.last + 1, ...s.list.map((r) => r.id + 1), ...s.taken.map((r) => r.id + 1));
		const record : CloseRecord = { id: this.last, steps: [step], until: this.now() + KEEP_MS };
		s.list.push(record);
		return record;
	}
	// the records past PRUNE_MS go (the worker's alarm, so none stays longer
	// when nothing else changes); resolves with when the next one is due
	prune() : Promise<number | undefined> {
		return this.change((s) => nextPrune(s));
	}
	// when the oldest record or watched tab is due to go (for the alarm), or
	// undefined
	async next() : Promise<number | undefined> {
		const value = await this.storage.get();
		return nextPrune({ list: validRecords(value), taken: [], watched: watchedTabs(value) });
	}
	// all of the newest close of record `id` had closed at `at`
	closed(id : number, at : number) : Promise<unknown> {
		return this.change((s) => {
			s.list = s.list.map((r) => r.id === id ? { ...r, steps: [...r.steps.slice(0, -1), { ...r.steps[r.steps.length - 1], done: at }] } : r);
		});
	}
	// a page shows record `id`'s note: no other page offers it
	markShown(id : number) : Promise<unknown> {
		return this.change((s) => {
			s.list = s.list.map((r) => r.id === id ? { ...r, shown: true } : r);
		});
	}
	// Record `id` for Undo, whatever its age (a note held past the 30
	// seconds); "taken" when an Undo had it already, undefined when it is gone.
	take(id : number) : Promise<CloseRecord | "taken" | undefined> {
		return this.change((s) => {
			const record = s.list.find((r) => r.id === id);
			if (record) s.taken.push({ id, taken: this.now() });
			s.list = s.list.filter((r) => r !== record);
			return record || (s.taken.some((r) => r.id === id) ? "taken" : undefined);
		});
	}
	// the tabs of `record` an Undo found still open (UndoBrowser.stillOpen)
	watch(record : { steps : CloseStep[] }, stillOpen : readonly ClosedTab[]) : Promise<unknown> {
		this.watching = true;
		this.adding++;
		return this.change((s) => {
			this.adding--;
			for (const t of stillOpen) {
				const step = record.steps.find((x) => x.tabs.includes(t));
				if (!step) continue;
				const window = step.windows.find((w) => w.id === t.windowId && !w.byTabs);
				const group = step.groups?.find((g) => g.id === t.groupId);
				s.watched = s.watched.filter((w) => w.watch.id !== t.id);
				s.watched.push({ watch: t, until: this.now() + WATCH_MS, ...(window ? { window } : {}), ...(step.orders ? { orders: step.orders } : {}), ...(group ? { group } : {}) });
			}
		});
	}
	// tabs.onRemoved: a watched tab gets a record; one closing with its window
	// waits for windowClosed
	tabClosed(tabId : number, windowId : number, windowClosing : boolean) : Promise<CloseRecord | undefined> {
		return this.changeWatched((s) => {
			const w = s.watched.find((x) => x.watch.id === tabId);
			if (!w) return false;
			if (windowClosing) {
				w.closingIn = windowId;
				return undefined;
			}
			// the window closes whole or, after Stay, not at all: this one
			// the user closed
			s.watched = s.watched.filter((x) => x !== w && !(w.window && x.window?.id === w.window.id));
			return w.window ? undefined : this.newRecord(s, { at: this.now(), done: this.now(), tabs: [w.watch], windows: [], ...(w.orders ? { orders: w.orders } : {}), ...(w.group ? { groups: [w.group] } : {}) });
		});
	}
	// windows.onRemoved: the watched tabs that closed with window `windowId`
	// get one record, with the window when their close noted it
	windowClosed(windowId : number) : Promise<CloseRecord | undefined> {
		return this.changeWatched((s) => {
			const gone = s.watched.filter((w) => w.closingIn === windowId);
			if (gone.length === 0) return false;
			s.watched = s.watched.filter((w) => w.closingIn !== windowId);
			const windows = [...new Map(gone.flatMap((w) => w.window ? [[w.window.id, w.window] as const] : [])).values()];
			const orders = [...new Map(gone.flatMap((w) => w.orders || []).map((o) => [o.join(), o])).values()];
			const groups = [...new Map(gone.flatMap((w) => w.group ? [[w.group.id, w.group] as const] : [])).values()];
			return this.newRecord(s, { at: this.now(), done: this.now(), tabs: gone.map((w) => w.watch), windows, orders, ...(groups.length ? { groups } : {}) });
		});
	}
	// `edit` answers false when it changed nothing
	private changeWatched(edit : (s : RecordState) => CloseRecord | undefined | false) : Promise<CloseRecord | undefined> {
		if (!this.watching) return Promise.resolve(undefined);
		return this.change((s) => {
			const out = edit(s);
			if (out !== false) return out;
			s.unchanged = true;
			return undefined;
		});
	}
	private change<T>(edit : (s : RecordState) => T) : Promise<T> {
		return this.queue.run(async () => {
			const value = await this.storage.get();
			const since = this.now() - PRUNE_MS;
			const s : RecordState = {
				list: validRecords(value).filter((r) => lastClose(r) > since),
				taken: takenRecords(value).filter((r) => r.taken > since),
				watched: watchedTabs(value).filter((w) => w.until > this.now()),
			};
			const out = edit(s);
			this.watching = s.watched.length > 0 || this.adding > 0;
			if (!s.unchanged) await this.storage.set([...s.taken.slice(-PRUNE_COUNT), ...s.watched, ...s.list.slice(-PRUNE_COUNT)]);
			return out;
		});
	}
}

// when the record's last close was
function lastClose(r : CloseRecord) : number {
	return r.steps[r.steps.length - 1].at;
}
// a record goes PRUNE_MS after its last close, a watched tab at its time
function nextPrune(s : RecordState) : number | undefined {
	const all = [...s.list.map((r) => lastClose(r) + PRUNE_MS), ...s.watched.map((w) => w.until)];
	return all.length ? Math.min(...all) : undefined;
}
function takenRecords(value : unknown) : TakenRecord[] {
	return (Array.isArray(value) ? value : []).filter((r) : r is TakenRecord =>
		!!r && typeof r === "object" && typeof r.id === "number" && typeof r.taken === "number" && !("steps" in r));
}
function watchedTabs(value : unknown) : WatchedTab[] {
	return (Array.isArray(value) ? value : []).filter((r) : r is WatchedTab =>
		!!r && typeof r === "object" && typeof r.until === "number" && !!r.watch && typeof r.watch === "object" && typeof r.watch.id === "number");
}
function validRecords(value : unknown) : CloseRecord[] {
	return (Array.isArray(value) ? value : []).filter((r) : r is CloseRecord =>
		!!r && typeof r === "object" && typeof r.id === "number" && typeof r.until === "number" && Array.isArray(r.steps) && r.steps.length > 0);
}
// the records in `value` (from storage) that a page may still offer at `now`
export function liveRecords(value : unknown, now : number) : CloseRecord[] {
	return validRecords(value).filter((r) => r.until > now);
}

// The start of an Undo in the worker: the first one (`byAddress`) notes that
// the question for "sessions" was asked; the worker outlives the popup,
// which Firefox may close to show the question. Then the record.
export async function startUndo(records : CloseRecords, id : number, byAddress : boolean, markAsked : () => Promise<unknown>) : Promise<CloseRecord | "taken" | undefined> {
	if (byAddress) await markAsked().catch(() => {});
	return records.take(id);
}

// ---- the browser's recently closed list ----

export interface RecentTab {
	sessionId? : string;
	url? : string;
	// its place when it closed; its window (Chrome says 0)
	index? : number;
	windowId? : number;
}
export interface Recent {
	// seconds in Chrome, ms in Firefox
	lastModified? : number;
	tab? : RecentTab;
	window? : { sessionId? : string, tabs? : RecentTab[] };
}

// Which entry of `recent` (newest first) stands for which closed window or
// tab: the first unused one with the same address (a window: the same
// addresses in order; a window of one tab may be listed as that tab), not
// older than its close nor newer than its end (a later close's tab with the
// same address; Chrome's times are whole seconds). Among a tab's entries, one at the place the tab had
// when it closed and in its window (where the browser says) comes first, so
// a tab with the same address closed by other means since is not taken for
// it. The tabs closed last are matched first (the list is newest first, the
// worker closes tabs in their order), so tabs with the same address each get
// their own; loose tabs before windows (closed first), so a one-tab window
// cannot take a loose tab's entry. Private ones are not matched.
export function matchRecent(record : { steps : CloseStep[] }, recent : readonly Recent[]) : Map<ClosedTab | ClosedWindow, string> {
	const out = new Map<ClosedTab | ClosedWindow, string>();
	const used = new Set<number>();
	const take = (at : number, key : ClosedTab | ClosedWindow) => {
		const e = recent[at];
		const id = e && (e.window || e.tab)!.sessionId;
		if (!id) return;
		used.add(at);
		out.set(key, id);
	};
	for (const step of [...record.steps].reverse()) {
		const fits = (e : Recent, i : number) => {
			if (used.has(i)) return false;
			const m = typeof e.lastModified === "number" && e.lastModified > 0 ? (e.lastModified < 1e11 ? e.lastModified * 1000 : e.lastModified) : undefined;
			return m === undefined || (m >= step.at - CLOSED_SLACK_MS && m <= (step.done ?? Infinity));
		};
		// a tab's place when it closed: the tabs of its window closed before
		// it (to its left, closed left to right) moved it along
		const placeAtClose = (t : ClosedTab) => t.index - step.tabs.filter((o) => o.windowId === t.windowId && o.index < t.index).length;
		const score = (e : RecentTab, t : ClosedTab) =>
			(typeof e.index === "number" ? (e.index === placeAtClose(t) ? 1 : -1) : 0) +
			(typeof e.windowId === "number" && e.windowId > 0 ? (e.windowId === t.windowId ? 2 : -2) : 0);
		const ownOf = (w : ClosedWindow) => step.tabs.filter((t) => t.windowId === w.id).sort((a, b) => a.index - b.index);
		const listedWindow = (w : ClosedWindow, e : Recent) => !!e.window && JSON.stringify((e.window.tabs || []).map((t) => t.url || "")) === JSON.stringify(ownOf(w).map((t) => t.url));
		// a window that went with its only tab may be listed as a window
		// (Firefox, Opera): then its tab needs no entry, a loose tab with the
		// same address keeps its own
		for (const w of [...step.windows].reverse()) if (w.byTabs && !w.incognito) take(recent.findIndex((e, i) => fits(e, i) && listedWindow(w, e)), w);
		for (const t of [...step.tabs].reverse()) {
			if (t.incognito || step.windows.some((w) => w.id === t.windowId && (!w.byTabs || out.has(w)))) continue;
			let best = -1, bestScore = -Infinity;
			recent.forEach((e, i) => {
				if (!fits(e, i) || e.window || !e.tab || e.tab.url !== t.url) return;
				const s = score(e.tab, t);
				if (s > bestScore) [best, bestScore] = [i, s];
			});
			take(best, t);
		}
		// windows close in their order too: the last first
		for (const w of [...step.windows].reverse()) {
			if (w.incognito || out.has(w)) continue;
			const own = ownOf(w);
			if (w.byTabs) {
				// or as that tab (Chrome, Edge), unless the browser says the
				// entry is of another window
				const id = own.length === 1 ? out.get(own[0]) : undefined;
				const from = recent.find((e) => e.tab && e.tab.sessionId === id)?.tab?.windowId;
				if (id && (!from || from < 0 || from === w.id)) out.set(w, id);
				continue;
			}
			take(recent.findIndex((e, i) => fits(e, i) && (listedWindow(w, e) || (!!e.tab && own.length === 1 && e.tab.url === own[0].url))), w);
		}
	}
	return out;
}

// ---- the Undo (the worker) ----

export interface MadeTab {
	id? : number;
	windowId? : number;
}
export interface OpenData {
	url? : string;
	pinned : boolean;
	cookieStoreId? : string;
	groupId? : number;
}
// the tab group calls of the Undo; every one may reject. Which groups are
// open is read from the tabs: `list` is empty and `update` does nothing in a
// worker that has no tabGroups API (yet)
export interface GroupBrowser {
	// the open groups by id, for their collapsed state
	list() : Promise<ReadonlyMap<number, TabGroup>>;
	// the open tabs by id
	tabs() : Promise<ReadonlyMap<number, { groupId? : number, windowId? : number, active? : boolean }>>;
	join(tabIds : number[], groupId : number, windowId : number) : Promise<unknown>;
	// a new group in that window; its id
	make(tabIds : number[], windowId : number) : Promise<number | undefined>;
	update(groupId : number, props : Partial<Pick<TabGroup, "title" | "color" | "collapsed">>) : Promise<unknown>;
}

// the browser calls the Undo needs; every one may reject
export interface UndoBrowser {
	// left out without the "sessions" permission
	recentlyClosed? : () => Promise<Recent[]>;
	restore? : (sessionId : string) => Promise<{ tab? : MadeTab, window? : { id? : number } } | void>;
	// the open windows, each one's active tab and its tab ids
	openWindows() : Promise<{ id : number, activeTabId? : number, tabIds? : number[] }[]>;
	createTab(data : OpenData & { windowId : number, index : number }) : Promise<MadeTab | void>;
	// a new window with one tab; its id and that tab's
	createWindow(data : OpenData & { incognito : boolean, type? : string, left? : number, top? : number, width? : number, height? : number }) : Promise<{ id? : number, tabId? : number } | void>;
	activate(tabId : number) : Promise<unknown>;
	// place, size or state of a window
	placeWindow(windowId : number, place : { left? : number, top? : number, width? : number, height? : number, state? : string }) : Promise<unknown>;
	// the ids of a window's tabs in their order; moves a tab in its window
	windowTabIds?(windowId : number) : Promise<number[]>;
	moveTab?(tabId : number, index : number) : Promise<unknown>;
	// the noted tabs still open, left alone (CloseRecords.watch); told before
	// anything opens, which takes a while: they may close meanwhile
	stillOpen?(tabs : ClosedTab[]) : Promise<unknown>;
	// tab groups; left out when the popup does not show them
	groups? : GroupBrowser;
	firefox : boolean;
	log?(...args : unknown[]) : void;
}

// What earlier Undos opened again, kept by the worker across Undos: the new
// id of a window or tab for its old one, and the tab orders those closes
// noted, so a later Undo of another close of the same window puts its tabs
// into that window and in their old order with those tabs.
export interface Reopened {
	windows : Map<number, number>;
	tabs : Map<number, number>;
	// tab groups made again
	groups : Map<number, number>;
	orders : { at : number, ids : number[] }[];
}
export function newReopened() : Reopened {
	return { windows: new Map(), tabs: new Map(), groups: new Map(), orders: [] };
}
// As kept in storage.session (the worker may stop between two Undos): ids
// and tab orders only, no addresses. An order goes once no record can need
// it any more: twice PRUNE_MS after its close.
export function reopenedToStore(r : Reopened) : unknown {
	return { windows: [...r.windows], tabs: [...r.tabs], groups: [...r.groups], orders: r.orders };
}
export function reopenedFromStore(value : unknown, now : number) : Reopened {
	const v = (value && typeof value === "object" ? value : {}) as { windows? : unknown, tabs? : unknown, groups? : unknown, orders? : unknown };
	const pairs = (x : unknown) => (Array.isArray(x) ? x : []).filter((p) : p is [number, number] =>
		Array.isArray(p) && p.length === 2 && typeof p[0] === "number" && typeof p[1] === "number");
	const orders = (Array.isArray(v.orders) ? v.orders : []).filter((o) : o is { at : number, ids : number[] } =>
		!!o && typeof o.at === "number" && o.at > now - 2 * PRUNE_MS && Array.isArray(o.ids) && o.ids.every((x : unknown) => typeof x === "number"));
	return { windows: new Map(pairs(v.windows)), tabs: new Map(pairs(v.tabs)), groups: new Map(pairs(v.groups)), orders };
}
// a map's newest id for `id` (an id opened again, maybe more than once)
function newest(map : Map<number, number>, id : number) : number {
	for (let i = 0; i < 20 && map.has(id); i++) id = map.get(id)!;
	return id;
}
const REOPENED_KEEP = 5000;
const ORDERS_KEEP = 50;
function remember<V>(map : Map<number, V>, from : number, to : V) {
	map.delete(from);
	map.set(from, to);
	while (map.size > REOPENED_KEEP) map.delete(map.keys().next().value!);
}

export interface UndoResult {
	total : number;
	failed : number;
}

// Opens with `data`; then without the container (gone since); then without
// the address (refused: file:, a page the browser will not open), so an
// empty tab holds the place. `lost`: the address did not come back.
async function openTab<D extends OpenData, R>(open : (data : D) => Promise<R>, data : D, log : (...a : unknown[]) => void) : Promise<{ made : R, lost : boolean } | null> {
	const { cookieStoreId, ...noBox } = data;
	const { url, ...noUrl } = noBox;
	const tries = [data, ...(cookieStoreId ? [noBox as D] : []), ...(url ? [noUrl as D] : [])];
	for (const d of tries) {
		try {
			return { made: await open(d), lost: !!data.url && !d.url };
		} catch (e) {
			log(e);
		}
	}
	return null;
}

// the groups the open tabs are in, each with its window
function groupsOf(tabs : ReadonlyMap<number, { groupId? : number, windowId? : number }>) : Map<number, number> {
	const out = new Map<number, number>();
	for (const t of tabs.values()) if (t.groupId !== undefined && t.groupId >= 0 && t.windowId !== undefined) out.set(t.groupId, t.windowId);
	return out;
}

// Puts the tabs an Undo opened again back into the tab groups their closes
// noted (`steps`, the newest first). A group that is still open, or that an
// Undo before made again, takes them and stays as it is now. One that went
// with its last tab is made again with its name and color, unless the
// browser's own list brought it back already. Collapsed as before, except a
// group that holds the active tab. `before`: the groups open when the Undo
// began, `collapsed`: which of them were collapsed.
async function regroup(steps : readonly CloseStep[], api : GroupBrowser, before : ReadonlySet<number>, collapsed : ReadonlySet<number>, reopened : Reopened, log : (...a : unknown[]) => void) : Promise<void> {
	const collapse = new Set<number>();
	for (const step of steps) for (const saved of step.groups || []) {
		try {
			const open = await api.tabs();
			const back = step.tabs.filter((t) => t.groupId === saved.id).sort((a, b) => a.index - b.index)
				.map((t) => newest(reopened.tabs, t.id)).filter((id) => open.has(id));
			if (back.length === 0) continue;
			// the groups open now, each with its window
			const now = groupsOf(open);
			let target = [newest(reopened.groups, saved.id), saved.id].find((id) => now.has(id));
			// one the browser brought back with a tab
			if (target === undefined) target = back.map((id) => open.get(id)!.groupId).find((id) => id !== undefined && now.has(id) && !before.has(id));
			if (target === undefined) {
				const windowId = open.get(back[0])!.windowId!;
				target = await api.make(back.filter((id) => open.get(id)!.windowId === windowId), windowId);
				if (target === undefined) continue;
			} else {
				const missing = back.filter((id) => open.get(id)!.groupId !== target);
				if (missing.length) await api.join(missing, target, now.get(target)!);
			}
			if (target !== saved.id) {
				const last = newest(reopened.groups, saved.id);
				if (last !== saved.id && last !== target) remember(reopened.groups, last, target);
				remember(reopened.groups, saved.id, target);
			}
			if (!before.has(target)) await api.update(target, { title: saved.title, color: saved.color });
			if (before.has(target) ? collapsed.has(target) : saved.collapsed) collapse.add(target);
		} catch (e) {
			log(e);
		}
	}
	if (collapse.size === 0) return;
	try {
		const open = [...(await api.tabs()).values()];
		for (const id of collapse) if (!open.some((t) => t.active && t.groupId === id)) await api.update(id, { collapsed: true }).catch(log);
	} catch (e) {
		log(e);
	}
}

// Takes `record` back, the newest close first, so each finds the windows as
// they were right after it. Through the recently closed list (`useList`) for
// a window that closed and for a tab whose window is still open; by address
// otherwise, and where the list fails. A window a later close shut and the
// Undo opened again is where the earlier closes' tabs go back.
export async function undoClose(all : { steps : CloseStep[] }, api : UndoBrowser, useList : boolean, reopened : Reopened = newReopened()) : Promise<UndoResult> {
	const log = api.log || (() => {});
	const before = await api.openWindows();
	const groupsBefore = api.groups ? await api.groups.tabs().then(groupsOf, () => undefined) : undefined;
	const collapsedBefore = new Set<number>();
	if (api.groups) for (const [id, g] of await api.groups.list().catch(() => new Map<number, TabGroup>())) if (g.collapsed) collapsedBefore.add(id);
	// a tab still open did not close (its page said "Stay"): left alone; so
	// is one that the Undo of another close of it opened again
	const openTabs = new Set(before.flatMap((w) => w.tabIds || []));
	// A tab closed twice (its page said "Stay" the first time) comes back
	// once: the newest close keeps it; an older close's window that loses
	// its tabs that way goes too.
	const seen = new Set<number>();
	const steps = [...all.steps].reverse().map((s) => {
		const tabs = s.tabs.filter((t) => !openTabs.has(newest(reopened.tabs, t.id)) && !openTabs.has(t.id) && !seen.has(t.id));
		for (const t of s.tabs) seen.add(t.id);
		return { ...s, tabs, windows: s.windows.filter((w) => tabs.some((t) => t.windowId === w.id)) };
	}).reverse();
	const record = { steps: steps.filter((s) => s.tabs.length > 0) };
	const result : UndoResult = { total: record.steps.reduce((n, s) => n + s.tabs.length, 0), failed: 0 };
	const stillOpen = all.steps.flatMap((s) => s.tabs).filter((t) => openTabs.has(t.id));
	if (stillOpen.length && api.stillOpen) await api.stillOpen(stillOpen).catch(log);
	const open = new Set(before.map((w) => w.id));
	const remap = new Map<number, number>();
	// windows an earlier Undo opened again for a window of this record
	for (const step of record.steps) for (const id of new Set(step.tabs.map((t) => t.windowId))) {
		const now = newest(reopened.windows, id);
		if (now !== id && open.has(now)) remap.set(id, now);
	}
	// those windows: the Undo of an older close of one tab made them, without
	// the place and state only the close of the whole window noted
	const unplaced = new Set(remap.keys());
	const into = (windowId : number) => remap.get(windowId) ?? (open.has(windowId) ? windowId : undefined);
	// a tab's ids: the one it has, and those it had before it was opened again
	const olds = new Map<number, number[]>();
	for (const from of reopened.tabs.keys()) {
		const id = newest(reopened.tabs, from);
		olds.set(id, [...(olds.get(id) || []), from]);
	}
	const idsOf = (id : number) => new Set([id, ...(olds.get(id) || [])]);
	const reopen = (t : ClosedTab, to : number | undefined) => {
		if (typeof to !== "number") return;
		olds.set(to, [...idsOf(t.id)]);
		// also for the id an Undo before gave it, closed again since: closes
		// that noted that one
		const last = newest(reopened.tabs, t.id);
		if (last !== t.id && last !== to) remember(reopened.tabs, last, to);
		remember(reopened.tabs, t.id, to);
	};
	// the tab orders known: those of closes Undone before, and this one's
	// (the oldest first)
	const orders = [...reopened.orders, ...all.steps.flatMap((s) => (s.orders || []).map((ids) => ({ at: s.at, ids })))].sort((a, b) => a.at - b.at);
	// Whether tab a was left of tab b, by the newest order that holds both
	// (a tab moved since an older close is where it was moved to); undefined
	// when none does
	const leftOf = (a : Set<number>, b : Set<number>) : boolean | undefined => {
		for (const o of [...orders].reverse()) {
			const i = o.ids.findIndex((x) => a.has(x)), j = o.ids.findIndex((x) => b.has(x));
			if (i >= 0 && j >= 0) return i < j;
		}
		return undefined;
	};
	// Where tab `t` goes back in window `windowId` (`self`: its own id when
	// it is in the window already): the place with the fewest tabs there on
	// the wrong side of it (one tab moved since does not take it along), next
	// to the tab that was left of it, else to the one that was right of it;
	// its old place when no order tells.
	const placeOf = async (t : ClosedTab, windowId : number, self? : number) : Promise<number> => {
		if (!api.windowTabIds) return t.index;
		const me = idsOf(t.id);
		const row = (await api.windowTabIds(windowId).catch(() => [] as number[])).filter((id) => id !== self).map((id) => leftOf(idsOf(id), me));
		if (row.every((left) => left === undefined)) return t.index;
		let wrong = row.filter((left) => left === true).length;
		let best = 0, least = wrong, nextToLeft = false;
		row.forEach((left, i) => {
			if (left === true) wrong--;
			else if (left === false) wrong++;
			if (wrong < least || (wrong === least && !nextToLeft)) {
				best = i + 1;
				least = wrong;
				nextToLeft = left === true;
			}
		});
		return best;
	};
	// in each window that got tabs back, the tab to make active at the end:
	// the one closed while active (the oldest close wins), else as before
	const activate = new Map<number, number | undefined>();
	const touch = (windowId : number, t : ClosedTab, tabId? : number) => {
		if (t.active && typeof tabId === "number") activate.set(windowId, tabId);
		else if (!activate.has(windowId)) activate.set(windowId, before.find((w) => w.id === windowId)?.activeTabId);
	};
	let picks = new Map<ClosedTab | ClosedWindow, string>();
	if (useList && api.recentlyClosed && api.restore) {
		try {
			picks = matchRecent(record, await api.recentlyClosed());
		} catch (e) {
			log(e);
		}
	}
	const data = (t : ClosedTab) : OpenData => ({
		url: t.url && (!api.firefox || firefoxCanOpen(t.url)) ? t.url : undefined, pinned: t.pinned,
		...(t.cookieStoreId ? { cookieStoreId: t.cookieStoreId } : {}), ...(t.groupId !== undefined ? { groupId: t.groupId } : {}),
	});
	// a tab that came back without its address (refused, or a Firefox about:
	// page it will not open) counts as not opened again
	const lost = (t : ClosedTab, made : { lost : boolean } | null) => !made || made.lost || (!!t.url && !data(t).url && !firefoxNewTab(t.url));
	const reopenWindow = async (w : ClosedWindow, tabs : ClosedTab[]) => {
		const [first, ...others] = tabs;
		const base = { ...data(first), incognito: w.incognito, ...(w.type ? { type: w.type } : {}) };
		// where it was; a place off the screens by now is refused: then anywhere
		let made = await openTab(api.createWindow, { ...base, left: w.left, top: w.top, width: w.width, height: w.height }, log);
		if (!made && w.left !== undefined) made = await openTab(api.createWindow, base, log);
		const win = made && made.made;
		if (!win || typeof win.id !== "number") {
			result.failed += tabs.length;
			return;
		}
		if (lost(first, made)) result.failed++;
		remap.set(w.id, win.id);
		reopen(first, win.tabId);
		let active = first.active ? win.tabId : undefined;
		for (let i = 0; i < others.length; i++) {
			const tab = await openTab(api.createTab, { ...data(others[i]), windowId: win.id, index: i + 1 }, log);
			if (lost(others[i], tab)) result.failed++;
			reopen(others[i], tab && tab.made ? tab.made.id : undefined);
			if (tab && tab.made && others[i].active) active = tab.made.id;
		}
		if (typeof active === "number" && active !== win.tabId) await api.activate(active).catch(log);
		if (w.state && w.state !== "normal") await api.placeWindow(win.id, { state: w.state }).catch(log);
	};

	for (const step of [...record.steps].reverse()) {
		// the windows it closed that are not open (nor opened again by this
		// Undo for a newer close: their tabs go back into that one)
		const closed = step.windows.filter((w) => into(w.id) === undefined);
		for (const w of step.windows) {
			const windowId = remap.get(w.id);
			if (windowId === undefined || !unplaced.delete(w.id)) continue;
			if (w.left !== undefined) await api.placeWindow(windowId, { left: w.left, top: w.top, width: w.width, height: w.height }).catch(log);
			if (w.state && w.state !== "normal") await api.placeWindow(windowId, { state: w.state }).catch(log);
		}
		for (const w of closed) {
			const id = picks.get(w);
			if (id) {
				try {
					const made = await api.restore!(id);
					const windowId = made ? (made.window ? made.window.id : made.tab && made.tab.windowId) : undefined;
					if (typeof windowId === "number") {
						remap.set(w.id, windowId);
						// its tabs' new ids, for the Undos of other closes of
						// it: the window comes back whole, its tabs in order
						const olds = step.tabs.filter((t) => t.windowId === w.id).sort((a, b) => a.index - b.index);
						if (made && !made.window && made.tab) reopen(olds[0], made.tab.id);
						else if (api.windowTabIds) {
							const news = await api.windowTabIds(windowId).catch(() => [] as number[]);
							if (news.length === olds.length) olds.forEach((t, i) => reopen(t, news[i]));
						}
						// a window of one tab listed as a tab: in a new window
						// (one this Undo made), wherever the browser put it
						if (made && !made.window && !open.has(windowId)) {
							await api.placeWindow(windowId, { left: w.left, top: w.top, width: w.width, height: w.height }).catch(log);
							if (w.state && w.state !== "normal") await api.placeWindow(windowId, { state: w.state }).catch(log);
						}
					}
					continue;
				} catch (e) {
					log(e);
				}
			}
			await reopenWindow(w, step.tabs.filter((t) => t.windowId === w.id).sort((a, b) => a.index - b.index));
		}
		// the other tabs: through the list where their own window is still
		// open (newest close first, each lands where it was), the rest by
		// address, from left to right at their old places
		const loose = step.tabs.filter((t) => !closed.some((w) => w.id === t.windowId));
		const byAddress : ClosedTab[] = [];
		for (const t of [...loose].reverse()) {
			const id = picks.get(t);
			if (!id || !open.has(t.windowId) || remap.has(t.windowId)) {
				byAddress.push(t);
				continue;
			}
			try {
				const made = await api.restore!(id);
				const tabId = made && made.tab ? made.tab.id : undefined;
				touch(t.windowId, t, tabId);
				reopen(t, tabId);
				// the browser puts it at its old place: next to its neighbours
				// instead, where closes of its window came back since
				if (typeof tabId === "number" && api.windowTabIds && api.moveTab) {
					const now = (await api.windowTabIds(t.windowId).catch(() => [] as number[])).indexOf(tabId);
					if (now >= 0) {
						const want = await placeOf(t, t.windowId, tabId);
						if (want !== now) await api.moveTab(tabId, want).catch(log);
					}
				}
			} catch (e) {
				log(e);
				byAddress.push(t);
			}
		}
		for (const t of byAddress.sort((a, b) => a.windowId - b.windowId || a.index - b.index)) {
			const windowId = into(t.windowId);
			if (windowId === undefined) {
				// its window is gone (closed since by other means): a new one
				await reopenWindow({ id: t.windowId, incognito: t.incognito }, [t]);
				continue;
			}
			const made = await openTab(api.createTab, { ...data(t), windowId, index: await placeOf(t, windowId) }, log);
			if (lost(t, made)) result.failed++;
			reopen(t, made && made.made ? made.made.id : undefined);
			touch(windowId, t, made && made.made ? made.made.id : undefined);
		}
	}
	for (const tabId of activate.values()) if (typeof tabId === "number") await api.activate(tabId).catch(log);
	if (api.groups && groupsBefore) await regroup([...record.steps].reverse(), api.groups, new Set(groupsBefore.keys()), collapsedBefore, reopened, log);
	for (const [from, to] of remap) {
		if (from === to) continue;
		// also for the window an Undo before opened for it, closed since
		const last = newest(reopened.windows, from);
		if (last !== from && last !== to) remember(reopened.windows, last, to);
		remember(reopened.windows, from, to);
	}
	for (const s of all.steps) for (const ids of s.orders || []) reopened.orders.push({ at: s.at, ids });
	reopened.orders.splice(0, Math.max(0, reopened.orders.length - ORDERS_KEEP));
	return result;
}
