"use strict";

import type * as browser from 'webextension-polyfill';
// .ts on purpose: Node runs these pure helpers directly in the tests
import {stringHashcode} from "./utils.ts";
import {orderWindows} from "./windowOrder.ts";
import type {WindowSort} from "./windowOrder.ts";

// Sorts windows the way the popup lists them. Without `by`: most recently
// active first (the worker's windowAge order), minimized ones last. A window
// the order does not know yet sorts first on purpose: it was just created,
// which makes it the most recent one; the worker adds it to windowAge a
// moment later. `by` is the "Window order" setting (./windowOrder.ts), with
// the windows' names and colors for the orders that go by them. Shared by
// the boot fetch and every later refresh, so both agree on the order.
export function sortWindows(windows : browser.Windows.Window[], windowAge : number[], by? : Partial<Omit<WindowSort, "windowAge">>) : browser.Windows.Window[] {
	return orderWindows(windows, { order: "age", reverse: false, minimizedLast: true, ...by, windowAge });
}

// The 32-bit hash that versions before 7.1.0 stored as a window's identity:
// a fold of the sorted tab urls, tabs without a url skipped. Weak (two
// windows with the same urls always collide, unrelated sets can), so it is
// only used to match entries that an older version stored; see matchOrphans.
export function hashcode(window : browser.Windows.Window) : number {
	let urls = [];
	for (let i = 0; i < window.tabs.length; i++) {
		if (!window.tabs[i].url) continue;
		urls.push(window.tabs[i].url);
	}
	urls.sort();

	let hash = 0;
	for (let i = 0; i < urls.length; i++) {
		const code = stringHashcode(urls[i]);
		hash = ((hash << 5) - hash) + code;
		hash = hash & hash; // Convert to 32bit integer
	}
	return hash;
}

// A window's identity across a browser restart: its tab count and a SHA-256
// of its sorted tab urls. A tab counts by its committed url, the page session
// restore brings back; only a tab that has none yet (still loading its first
// page) counts by its pendingUrl, and a tab without either as an empty one.
// cleanUp re-attaches a stored name or color to the live window with the same
// fingerprint (matchOrphans). A short string, so storage stays small however
// many tabs a window has.
export const FINGERPRINT_VERSION = "2";

export async function windowFingerprint(window : browser.Windows.Window) : Promise<string> {
	const tabs = window.tabs || [];
	const urls : string[] = [];
	for (const tab of tabs) urls.push(tab.url || tab.pendingUrl || "");
	urls.sort();
	const bytes = new TextEncoder().encode(JSON.stringify(urls));
	const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
	let hex = "";
	// 128 bits are plenty to tell windows apart
	for (let i = 0; i < 16; i++) hex += digest[i].toString(16).padStart(2, "0");
	return FINGERPRINT_VERSION + ":" + tabs.length + ":" + hex;
}

// what windowHashes holds per window id: a fingerprint, or the old 32-bit
// hash for entries stored before 7.1.0 (upgraded on the next save)
export type StoredPrint = string | number;

// pages a fresh window opens on: a window showing only these says nothing
// about which window it used to be
const BLANK_PAGES = new Set([
	"chrome://newtab/", "chrome://new-tab-page/", "edge://newtab/", "about:newtab",
	"about:home", "about:blank", "about:privatebrowsing",
]);

// What a window looks like when its tabs are no longer exactly the stored
// ones: a short hash per tab address (new tab and blank pages left out, they
// say nothing), sorted, and where the window stood. Kept per named or colored
// window next to its fingerprint. After a restart a window can come back with
// a tab more or less (a page that redirected, a tab closed while the browser
// shut down, an extra empty tab); the fingerprint then no longer matches and
// the name would wait forever. matchOrphans compares sketches for those.
export interface WindowSketch {
	t : string[];
	// how many tabs the window has, only stored when t was cut (SKETCH_MAX_TABS)
	n? : number;
	// left, top, width, height
	b? : number[];
}

// A window with more tabs keeps only its SKETCH_MAX_TABS smallest hashes: a
// fixed, evenly spread sample of its tabs (the hash of an address says nothing
// about the page), so storage stays small for windows with thousands of tabs.
// Two such samples must not be compared like two full lists, see sketchOverlap.
export const SKETCH_MAX_TABS = 400;

export function windowSketch(window : browser.Windows.Window) : WindowSketch {
	const t : string[] = [];
	for (const tab of window.tabs || []) {
		const url = tab.url || tab.pendingUrl || "";
		if (!url || BLANK_PAGES.has(url)) continue;
		t.push((stringHashcode(url) >>> 0).toString(36));
	}
	t.sort();
	const sketch : WindowSketch = { t: t.slice(0, SKETCH_MAX_TABS) };
	if (t.length > SKETCH_MAX_TABS) sketch.n = t.length;
	const b = [window.left, window.top, window.width, window.height];
	if (b.every((n) => typeof n === "number")) sketch.b = b as number[];
	return sketch;
}

// Shared tabs over all tabs of both windows (0 to 1), a tab open twice counted
// twice. Both lists sorted, as windowSketch stores them.
export function overlapScore(a : string[], b : string[]) : number {
	if (a.length === 0 || b.length === 0) return 0;
	let i = 0, j = 0, shared = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) { shared++; i++; j++; }
		else if (a[i] < b[j]) i++;
		else j++;
	}
	return shared / (a.length + b.length - shared);
}

// overlapScore for two sketches, of which one or both may be cut to their
// SKETCH_MAX_TABS smallest hashes. Comparing a cut list like a full one is
// wrong in both directions: a window that kept 400 of 1000 tabs would share
// only part of the other's sample and score far too low, and a window that
// holds just the sampled tabs of a far larger one would score a full match.
// So for cut sketches the score is taken over the smallest hashes of both
// together, as many as the sample is long: of those, the share that both
// windows hold. That estimates shared tabs over all tabs of the full
// windows, to within a few percent at this sample size. Two windows can
// never share more than the smaller one has, so the score is also capped by
// their tab counts: a window made of just the sampled tabs of a far larger
// one would otherwise look identical to it.
export function sketchOverlap(a : WindowSketch, b : WindowSketch) : number {
	const cut = Math.min(a.t.length >= SKETCH_MAX_TABS ? a.t.length : Infinity, b.t.length >= SKETCH_MAX_TABS ? b.t.length : Infinity);
	if (cut === Infinity) return overlapScore(a.t, b.t);
	if (a.t.length === 0 || b.t.length === 0) return 0;
	let i = 0, j = 0, seen = 0, shared = 0;
	while (seen < cut && (i < a.t.length || j < b.t.length)) {
		if (i < a.t.length && j < b.t.length && a.t[i] === b.t[j]) { shared++; i++; j++; }
		else if (j >= b.t.length || (i < a.t.length && a.t[i] < b.t[j])) i++;
		else j++;
		seen++;
	}
	const na = a.n || a.t.length, nb = b.n || b.t.length;
	return Math.min(shared / seen, Math.min(na, nb) / Math.max(na, nb));
}

export function sameSketch(a : WindowSketch | undefined, b : WindowSketch | undefined) : boolean {
	return !!a && !!b && JSON.stringify([a.t, a.b || null, a.n || 0]) === JSON.stringify([b.t, b.b || null, b.n || 0]);
}

// 1 for a window in the same place with the same size, down to 0 for one far
// off; 0 when either is unknown. Only ever breaks a tie between windows whose
// tabs fit about equally well.
export function boundsScore(a : number[] | undefined, b : number[] | undefined) : number {
	if (!a || !b) return 0;
	let off = 0;
	for (let i = 0; i < 4; i++) off += Math.abs(a[i] - b[i]);
	if (off <= 16) return 1;
	return off >= 800 ? 0 : 1 - off / 800;
}

// How much of two windows' tabs must be shared for a name to go across,
// by how long the name has been waiting (ms). Strict at first: while the
// browser is still bringing windows back, a half filled window can look like
// the wrong one, and the right one may not be there yet. Then the bar drops
// to about half, so a window that really changed still gets its name.
export function overlapBar(waited : number) : number {
	if (waited < 20 * 1000) return 0.9;
	if (waited < 60 * 1000) return 0.75;
	if (waited < 180 * 1000) return 0.6;
	return 0.5;
}
// when the bar drops, for the retries after a browser start
export const OVERLAP_STEPS = [20 * 1000, 60 * 1000, 180 * 1000];

// A name still waiting after a pass at `now`: when to look again (ms from
// now), a moment after the bar next drops for an entry waiting since
// `since`. undefined once the bar is at its lowest: from then on only a
// change to the windows or tabs can help, and those run their own passes.
export function nextOverlapRetry(since : number, now : number) : number | undefined {
	for (const step of OVERLAP_STEPS) {
		if (now - since < step) return since + step - now + 500;
	}
	return undefined;
}

export interface LivePrint {
	id : number;
	print : string;
	legacy : number;
	// absent in callers that only match exactly
	sketch? : WindowSketch;
	// no tab has a url yet (a window that is still opening): nothing to
	// recognize it by
	empty : boolean;
	// every tab is a new tab or blank page: may be a window session restore
	// brought back, or one the user just opened (Ctrl+N)
	blank : boolean;
	incognito : boolean;
}

export async function livePrints(window : browser.Windows.Window) : Promise<LivePrint> {
	const tabs = window.tabs || [];
	const urls = tabs.map((tab) => tab.url || tab.pendingUrl || "");
	return {
		id: window.id,
		print: await windowFingerprint(window),
		legacy: hashcode(window),
		sketch: windowSketch(window),
		empty: !urls.some((url) => !!url),
		blank: urls.every((url) => !url || BLANK_PAGES.has(url)),
		incognito: !!window.incognito,
	};
}

function groupBy<K, V>(items : Iterable<V>, key : (item : V) => K) : Map<K, V[]> {
	const groups = new Map<K, V[]>();
	for (const item of items) {
		const k = key(item);
		const group = groups.get(k);
		if (group) group.push(item);
		else groups.set(k, [item]);
	}
	return groups;
}

// Which stored entry goes to which live window, as orphan id -> live window
// id. `live` are the windows that may take an entry (those without a name or
// color of their own), `orphans` the ids of stored entries whose window is
// gone. Entries and windows with the same fingerprint are paired in a fixed
// order: entries by their old id (the order the windows were created in last
// session), windows by their new id (the order the restore recreates them in).
// With two identical windows the names may come back swapped, but they come
// back; leaving such entries unmatched would only let them age out.
//
// Never handed out: entries to a window that has no url yet (still opening)
// or to an incognito window (session restore never brings those back). A
// window showing only new tab pages takes only an entry from the restart
// (negative id), and only if it was there at the first cleanUp pass after the
// browser start (`startWindows`): that is a window session restore brought
// back. One opened later (Ctrl+N) is a new window, not a restored one.
// Entries an older version stored carry the old hash; they match the same
// way on the old hash, after the fingerprints, among the windows still free.
//
// Last, with `loose`: entries and windows still without a partner are paired
// by how many tabs they share (overlapScore of their sketches). Every pair at
// or above the entry's bar (loose.bar, see overlapBar) is a candidate; the
// best pairs are taken first, so a window goes to the entry it fits best, not
// to the first one that would accept it. Between pairs that fit about equally
// well, the window in the same place with the same size wins, then the one
// with the closer tab count, then the creation order as above. "About
// equally" is a number on purpose, not only an exact tie: the same place is
// worth 0.05 of overlap (PLACE_BONUS) and the same tab count 0.02
// (COUNT_BONUS), so a window in the old place beats one that shares up to 5%
// more tabs, and never one that fits clearly better. Two restored windows
// rarely share exactly the same fraction, so an exact tie alone would leave
// the place unused. A window that
// shows only new tab pages has no tabs to compare and is never taken here.
const PLACE_BONUS = 0.05;
const COUNT_BONUS = 0.02;

export interface LooseMatch {
	sketches : Map<number, WindowSketch>;
	bar : (orphanId : number) => number;
}

export function matchOrphans(live : LivePrint[], stored : Map<number, StoredPrint>, orphans : Set<number>, startWindows : Set<number> = new Set(), loose? : LooseMatch) : Map<number, number> {
	const pairs = new Map<number, number>();
	const taken = new Set<number>();
	const windows = live.filter((w) => !w.empty && !w.incognito).sort((a, b) => a.id - b.id);
	const entries = [...orphans].filter((id) => stored.has(id)).sort((a, b) => Math.abs(a) - Math.abs(b));

	const pass = function (isScheme : (v : StoredPrint) => boolean, liveKey : (w : LivePrint) => StoredPrint) {
		const liveByPrint = groupBy(windows.filter((w) => !taken.has(w.id)), liveKey);
		for (const id of entries) {
			const print = stored.get(id);
			if (pairs.has(id) || !isScheme(print)) continue;
			const window = (liveByPrint.get(print) || []).find((w) => !taken.has(w.id) && (!w.blank || (id < 0 && startWindows.has(w.id))));
			if (!window) continue;
			pairs.set(id, window.id);
			taken.add(window.id);
		}
	};
	pass((v) => typeof v === "string", (w) => w.print);
	pass((v) => typeof v === "number", (w) => w.legacy);

	if (loose) {
		const candidates : { id : number, windowId : number, rank : number }[] = [];
		// entries without a stored print are still entries: only names and colors decide what an orphan is
		for (const id of [...orphans].sort((a, b) => Math.abs(a) - Math.abs(b))) {
			const sketch = loose.sketches.get(id);
			if (pairs.has(id) || !sketch || sketch.t.length === 0) continue;
			const bar = loose.bar(id);
			for (const w of windows) {
				if (taken.has(w.id) || w.blank || !w.sketch || w.sketch.t.length === 0) continue;
				const score = sketchOverlap(sketch, w.sketch);
				if (score < bar) continue;
				const na = sketch.n || sketch.t.length, nb = w.sketch.n || w.sketch.t.length;
				const counts = 1 - Math.abs(na - nb) / Math.max(na, nb);
				candidates.push({ id, windowId: w.id, rank: score + PLACE_BONUS * boundsScore(sketch.b, w.sketch.b) + COUNT_BONUS * counts });
			}
		}
		// stable sort: equal ranks stay in entry order, then window order
		candidates.sort((a, b) => b.rank - a.rank);
		for (const c of candidates) {
			if (pairs.has(c.id) || taken.has(c.windowId)) continue;
			pairs.set(c.id, c.windowId);
			taken.add(c.windowId);
		}
	}
	return pairs;
}

// Browser start: every stored id is from the previous session, so each
// entry moves to the negative of its id, which no live window can have. An
// entry still waiting from an earlier restart may already sit on that
// negative id; it moves to a fresh negative id first, the same one in every
// map, so neither entry overwrites the other.
export function forgetIds(maps : Map<number, unknown>[]) : Map<number, unknown>[] {
	const ids = new Set<number>();
	for (const map of maps) for (const id of map.keys()) ids.add(id);
	let next = 0;
	for (const id of ids) next = Math.min(next, id, -id);
	const remap = new Map<number, number>();
	for (const id of [...ids].sort((a, b) => b - a)) {
		if (id < 0 && ids.has(-id)) remap.set(id, --next);
		else if (id > 0) remap.set(id, -id);
	}
	return maps.map((map) => {
		const moved = new Map<number, unknown>();
		for (const [id, value] of map) moved.set(remap.has(id) ? remap.get(id) : id, value);
		return moved;
	});
}

export interface WindowStore {
	names : Map<number, string>;
	colors : Map<number, string>;
	hashes : Map<number, StoredPrint>;
	// orphan id -> when it was first seen without a window
	orphaned : Map<number, number>;
	// what the window looked like (matchOrphans, loose pass); absent in
	// stores from before 7.1.0, filled as the windows are seen
	sketches? : Map<number, WindowSketch>;
}

export type StoreKey = keyof WindowStore;

// Firefox only, with the optional "sessions" permission: the name and color a
// window carries in itself (sessions.setWindowValue). Firefox keeps these
// with the window in its own session data, so a window the browser brings
// back (restart, reopened from the history) still says which one it is, also
// when its tabs changed or another window has the same tabs.
export interface WindowTag {
	name? : string;
	color? : string;
}

export interface Reconciled {
	changed : Set<StoreKey>;
	// windows that got a name or color back, for the popup to redraw
	refresh : number[];
	// entries from a restart are still waiting for their window
	restartOrphans : boolean;
	// ms until the bar of the loose match next drops for a name that is still
	// waiting (nextOverlapRetry), counted from the same moment the bar itself
	// is; undefined when no waiting name can gain from another look. Names
	// from a restart and names of windows closed in this session alike.
	retryIn? : number;
}

// One cleanUp pass over the stored window entries, changing `store` in place:
// hands entries whose window is gone to the matching live window
// (matchOrphans), upgrades old 32-bit hashes of live windows, stamps
// unmatched entries with when they lost their window and, with removeOld,
// drops those gone for over maxAge, after the matching, so an entry whose
// window is back is never aged out in the same pass. `live` holds every live
// window, `startWindows` those of the first pass after the browser start
// (matchOrphans). `tagged` holds what live windows carry in themselves
// (WindowTag): such a window gets exactly that name and color, before any
// fingerprint is looked at. The stored entry it came from (same name, with
// the same color if there are several; or same color when it has no name) is
// used up, so it cannot go to a second window
// or wait until it ages out. A window the store already knows keeps what the
// store says. `restoreStart` is when the browser started (0: unknown): an
// entry counts as waiting since then, or since it lost its window if that
// was later, which sets how alike a window must be to take it (overlapBar).
export function reconcile(store : WindowStore, live : LivePrint[], now : number, removeOld : boolean, maxAge : number, startWindows : Set<number> = new Set(), tagged : Map<number, WindowTag> = new Map(), restoreStart = 0) : Reconciled {
	const { names, colors, hashes, orphaned } = store;
	const sketches = store.sketches || (store.sketches = new Map<number, WindowSketch>());
	const sketchOf = new Map(live.map((w) => [w.id, w.sketch]));
	// an entry not stamped yet lost its window just now
	const waitingSince = (id : number) => Math.max(orphaned.has(id) ? orphaned.get(id) : now, restoreStart);
	const setSketch = function (windowId : number) {
		const sketch = sketchOf.get(windowId);
		if (sketch) sketches.set(windowId, sketch);
		else sketches.delete(windowId);
		changed.add("sketches");
	};
	const changed = new Set<StoreKey>();
	const refresh : number[] = [];
	const liveIds = new Set(live.map((w) => w.id));

	for (const w of live.slice().sort((a, b) => a.id - b.id)) {
		const tag = tagged.get(w.id);
		if (!tag || (!tag.name && !tag.color)) continue;
		if (names.has(w.id) || colors.has(w.id)) continue;
		// the entry this window left behind: one with the same name (a
		// color-only tag: a color-only entry of that color). Among several,
		// first the one whose color is the tag's too (two closed windows can
		// share a name), then one whose tabs still match, then the oldest id
		const sameColor = (id : number) => Number(colors.get(id) === tag.color);
		const sameTabs = (id : number) => Number(hashes.get(id) === w.print);
		const gone = [...new Set([...names.keys(), ...colors.keys()])]
			.filter((id) => !liveIds.has(id) && (tag.name ? names.get(id) === tag.name : !names.has(id) && colors.get(id) === tag.color))
			.sort((a, b) => sameColor(b) - sameColor(a) || sameTabs(b) - sameTabs(a) || Math.abs(a) - Math.abs(b));
		if (gone.length > 0) {
			const id = gone[0];
			if (names.delete(id)) changed.add("names");
			if (colors.delete(id)) changed.add("colors");
			if (hashes.delete(id)) changed.add("hashes");
			if (sketches.delete(id)) changed.add("sketches");
		}
		if (tag.name) {
			names.set(w.id, tag.name);
			changed.add("names");
		}
		if (tag.color) {
			colors.set(w.id, tag.color);
			changed.add("colors");
		}
		hashes.set(w.id, w.print);
		changed.add("hashes");
		setSketch(w.id);
		refresh.push(w.id);
	}

	const orphans = new Set<number>();
	for (const id of [...names.keys(), ...colors.keys()]) {
		if (!liveIds.has(id)) orphans.add(id);
	}

	if (orphans.size > 0) {
		// a window that already has a name or color must not adopt a stale one
		const free = live.filter((w) => !names.has(w.id) && !colors.has(w.id));
		const prints = new Map(live.map((w) => [w.id, w.print]));
		const loose : LooseMatch = {
			sketches,
			bar: (id) => overlapBar(now - waitingSince(id)),
		};
		for (const [id, windowId] of matchOrphans(free, hashes, orphans, startWindows, loose)) {
			refresh.push(windowId);
			if (names.has(id)) {
				names.set(windowId, names.get(id));
				names.delete(id);
				changed.add("names");
			}
			if (colors.has(id)) {
				colors.set(windowId, colors.get(id));
				colors.delete(id);
				changed.add("colors");
			}
			hashes.set(windowId, prints.get(windowId));
			hashes.delete(id);
			changed.add("hashes");
			sketches.delete(id);
			setSketch(windowId);
			orphans.delete(id);
		}
	}

	// live windows still carrying the 32-bit hash of an older version get
	// their fingerprint now, so they are recognized by it after the next restart
	for (const w of live) {
		if (typeof hashes.get(w.id) !== "number") continue;
		hashes.set(w.id, w.print);
		changed.add("hashes");
	}

	// a named or colored window gets its sketch as it is now: one the store
	// has none of yet (named before 7.1.0), and one that was moved or resized
	// since (no tab changed, so nothing else wrote it), so the place it is
	// recognized by after the next restart is where it last stood
	for (const w of live) {
		if (!w.sketch || (!names.has(w.id) && !colors.has(w.id))) continue;
		if (sameSketch(sketches.get(w.id), w.sketch)) continue;
		setSketch(w.id);
	}

	// remember when each still unmatched entry was first seen without a
	// window, forget the ones that got a window back
	for (const id of orphans) {
		if (!orphaned.has(id)) {
			orphaned.set(id, now);
			changed.add("orphaned");
		}
	}
	for (const id of [...orphaned.keys()]) {
		if (!orphans.has(id)) {
			orphaned.delete(id);
			changed.add("orphaned");
		}
	}

	if (removeOld) {
		for (const id of [...orphans]) {
			if (now - orphaned.get(id) < maxAge) continue;
			if (names.delete(id)) changed.add("names");
			if (colors.delete(id)) changed.add("colors");
			if (hashes.delete(id)) changed.add("hashes");
			if (sketches.delete(id)) changed.add("sketches");
			orphaned.delete(id);
			changed.add("orphaned");
			orphans.delete(id);
		}
		// a hash without a name or color carries nothing worth keeping
		for (const id of [...hashes.keys()]) {
			if (!liveIds.has(id) && !names.has(id) && !colors.has(id)) {
				hashes.delete(id);
				changed.add("hashes");
			}
		}
		for (const id of [...sketches.keys()]) {
			if (!names.has(id) && !colors.has(id)) {
				sketches.delete(id);
				changed.add("sketches");
			}
		}
	}

	// only a name with a sketch can be handed out by the loose match
	let retryIn : number | undefined;
	for (const id of orphans) {
		if (!sketches.has(id)) continue;
		const wait = nextOverlapRetry(waitingSince(id), now);
		if (wait !== undefined && (retryIn === undefined || wait < retryIn)) retryIn = wait;
	}

	return { changed, refresh, restartOrphans: [...orphans].some((id) => id < 0), retryIn };
}

// Firefox shows a window's name in front of the window title, in the title
// bar and the taskbar (windows.update titlePreface). An empty preface takes
// it away again.
export function titlePreface(name : string | undefined) : string {
	return name ? name + " - " : "";
}

// Firefox does not keep the preface with the window: after a browser restart,
// or when a closed window is reopened, the title is plain again (real restart
// of Firefox 158, 2026-12-08). So every window that cleanUp gave its entry
// back to (Reconciled.refresh) and that has a name gets its preface set
// again, as [window id, preface]. A window that only got a color back has
// nothing to show in its title.
export function prefacesAfterMatch(refresh : number[], names : Map<number, string>) : [number, string][] {
	const out : [number, string][] = [];
	for (const windowId of refresh) {
		const name = names.get(windowId);
		if (name) out.push([windowId, titlePreface(name)]);
	}
	return out;
}

// Browser start, as the worker keeps it in storage.session: when it was,
// until when tab changes retry the matching, and the windows seen within
// START_GRACE of it, which count as restored (matchOrphans: only those may
// take a restart entry while they show nothing but new tab pages).
export interface RestoreState {
	start : number;
	until : number;
	startWindows : number[];
}

export const START_GRACE = 10 * 1000;

// after a cleanUp pass that saw `liveIds` at `now`
export function restoreAfterPass(state : RestoreState | undefined, now : number, liveIds : number[]) : RestoreState | undefined {
	if (!state || now - state.start >= START_GRACE) return state;
	const ids = new Set(state.startWindows);
	for (const id of liveIds) ids.add(id);
	if (ids.size === state.startWindows.length) return state;
	return {...state, startWindows: [...ids]};
}

// the windows that may take a blank restart entry now: none once the
// restore window is over
export function restoreStartWindows(state : RestoreState | undefined, now : number) : Set<number> {
	if (!state || now >= state.until) return new Set();
	return new Set(state.startWindows);
}
