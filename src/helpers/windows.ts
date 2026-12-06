"use strict";

import type * as browser from 'webextension-polyfill';
// .ts on purpose: Node runs these pure helpers directly in the tests
import {stringHashcode} from "./utils.ts";

// Sorts windows the way the popup lists them: most recently active first
// (the worker's windowAge order), minimized ones last. A window the order
// does not know yet (indexOf -1) sorts first on purpose: it was just created,
// which makes it the most recent one; the worker adds it to windowAge a
// moment later. Shared by the boot fetch and every later refresh, so both
// agree on the order.
export function sortWindows(windows : browser.Windows.Window[], windowAge : number[]) : browser.Windows.Window[] {
	return windows.slice().sort(function (a, b) {
		const aSort = windowAge.indexOf(a.id);
		const bSort = windowAge.indexOf(b.id);
		if (a.state === "minimized" && b.state !== "minimized") return 1;
		if (b.state === "minimized" && a.state !== "minimized") return -1;
		if (aSort < bSort) return -1;
		if (aSort > bSort) return 1;
		return 0;
	});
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
// of its sorted tab urls (a loading tab counts by its pendingUrl, where it is
// going, not the page it is leaving; a tab without a url counts as an empty one).
// cleanUp re-attaches a stored name or color to the live window with the same
// fingerprint (matchOrphans). A short string, so storage stays small however
// many tabs a window has.
export const FINGERPRINT_VERSION = "2";

export async function windowFingerprint(window : browser.Windows.Window) : Promise<string> {
	const tabs = window.tabs || [];
	const urls : string[] = [];
	for (const tab of tabs) urls.push(tab.pendingUrl || tab.url || "");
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

export interface LivePrint {
	id : number;
	print : string;
	legacy : number;
	// no tab has a url yet (a window that is still opening, such as the
	// pop-out window): nothing to recognize it by
	empty : boolean;
}

export async function livePrints(window : browser.Windows.Window) : Promise<LivePrint> {
	const tabs = window.tabs || [];
	return {
		id: window.id,
		print: await windowFingerprint(window),
		legacy: hashcode(window),
		empty: !tabs.some((tab) => !!(tab.url || tab.pendingUrl)),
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
// gone. An entry goes to a window only when it is the only orphan with that
// fingerprint and the window the only live one with it: with two candidates
// either way there is no telling which is which, so the entry stays an orphan
// and a later pass can still place it. Entries an older version stored carry
// the old hash; they match the same way on the old hash, after the
// fingerprints, and never to a window that already took an entry.
export function matchOrphans(live : LivePrint[], stored : Map<number, StoredPrint>, orphans : Set<number>) : Map<number, number> {
	const pairs = new Map<number, number>();
	const taken = new Set<number>();
	const windows = live.filter((w) => !w.empty);
	const entries = [...orphans].filter((id) => stored.has(id));

	const pass = function (isScheme : (v : StoredPrint) => boolean, liveKey : (w : LivePrint) => StoredPrint) {
		const byPrint = groupBy(entries.filter((id) => isScheme(stored.get(id))), (id) => stored.get(id));
		const liveByPrint = groupBy(windows, liveKey);
		for (const [print, ids] of byPrint) {
			const matches = liveByPrint.get(print) || [];
			if (ids.length !== 1 || matches.length !== 1) continue;
			if (taken.has(matches[0].id)) continue;
			pairs.set(ids[0], matches[0].id);
			taken.add(matches[0].id);
		}
	};
	pass((v) => typeof v === "string", (w) => w.print);
	pass((v) => typeof v === "number", (w) => w.legacy);
	return pairs;
}
