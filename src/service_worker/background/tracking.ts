"use strict";

import {livePrints, reconcile, forgetIds} from "@helpers/windows"
import type {RestorePhase, StoredPrint, StoreKey, WindowStore} from "@helpers/windows"
import {notifyRefresh} from "@background/actions";
import {debounce} from "@helpers/utils";
import {getLocalStorageMap, setLocalStorageMaps, getLocalStorage, setLocalStorage, serialized} from "@helpers/storage";
import * as S from "@strings";
import * as browser from 'webextension-polyfill';

export const cleanupDebounce = debounce(cleanUp, 500);

// A name or color whose window has been gone this long is dropped for good.
// Shorter and a window reopened from the history would lose its name; the
// browser restart case is unaffected, restored windows get their entries back
// within seconds through the fingerprint match below.
const ORPHAN_MAX_AGE = 24 * 60 * 60 * 1000;

// Window ids are small numbers that start over with every browser session, so
// after a restart a stored id says nothing about which window it belonged to:
// the restored "Work" window may well get the id a window named "Old" had
// last week. Called once at browser start, this moves every stored entry to
// a negative id, which no live window can ever have (forgetIds). From then on
// only the fingerprint match below can hand an entry to a window, and entries
// that never match age out.
export async function forgetWindowIds() {
	await serialized(async function () {
		const maps = [];
		for (const key of STORE_KEYS) maps.push(await getLocalStorageMap<number, unknown>(key));
		const moved = forgetIds(maps);
		await setLocalStorageMaps(STORE_KEYS.map((key, i) => [key, moved[i]]));
		restoreUntil = Date.now() + RESTORE_WINDOW;
		noteRestoreActivity();
	});
}

const STORE_KEYS = [S.windowNames, S.windowColors, S.windowHashes, S.windowOrphaned];
const STORE_FIELDS : StoreKey[] = ["names", "colors", "hashes", "orphaned"];

// Session restore adds windows one by one and fills each with its tabs over a
// few seconds (Firefox shows placeholders first). A window seen half restored
// can look like another one, and one of two identical windows can be back
// before the other, so for RESTORE_WINDOW after browser start, while restart
// entries still wait, they are only handed out once no window or tab has
// arrived for RESTORE_SETTLE (matchOrphans, phase). Every arrival in that
// time pushes a cleanUp to RESTORE_SETTLE after it.
const RESTORE_WINDOW = 2 * 60 * 1000;
const RESTORE_SETTLE = 3000;
let restoreUntil = 0;
let lastArrival = 0;
const settledCleanUp = debounce(cleanUp, RESTORE_SETTLE + 100);

// a window was created, a tab created or attached, or a tab got its url
export function noteRestoreActivity() {
	const now = Date.now();
	if (now >= restoreUntil) return;
	lastArrival = now;
	settledCleanUp();
}

function restorePhase(now : number) : RestorePhase {
	if (now >= restoreUntil) return "normal";
	return now - lastArrival < RESTORE_SETTLE ? "settling" : "restoring";
}

// Re-attaches window names, colors and hashes after the browser gave the
// windows new ids (restart, reopen from history), and with remove_old purges
// the entries that have been without a window for over ORPHAN_MAX_AGE.
export function cleanUp(remove_old = false) : Promise<void> {
	return serialized(function () {
		return cleanUpLocked(remove_old);
	});
}

async function cleanUpLocked(remove_old : boolean) {
	const activewindows = await browser.windows.getAll({populate: true});
	const windowids : number[] = [];
	for (const _w of activewindows) {
		if (_w.id === undefined) continue;
		windowids.push(_w.id);
	}

	// forget closed windows in the recency order
	let windows = await getLocalStorage(S.windowAge, []);
	if (!(windows instanceof Array)) windows = [];
	let windowsChanged = false;
	for (let i = windows.length - 1; i >= 0; i--) {
		if (windowids.indexOf(windows[i]) < 0) {
			windows.splice(i, 1);
			windowsChanged = true;
		}
	}
	// the popup re-renders on every windowAge write, so only write a change
	if (windowsChanged) await setLocalStorage(S.windowAge, windows);

	const store : WindowStore = {
		names: await getLocalStorageMap<number, string>(S.windowNames),
		colors: await getLocalStorageMap<number, string>(S.windowColors),
		hashes: await getLocalStorageMap<number, StoredPrint>(S.windowHashes),
		orphaned: await getLocalStorageMap<number, number>(S.windowOrphaned),
	};
	const live = await Promise.all(activewindows.filter((w) => w.id !== undefined).map(livePrints));
	const now = Date.now();
	const result = reconcile(store, live, now, remove_old, ORPHAN_MAX_AGE, restorePhase(now));
	for (const windowId of result.refresh) console.log("found by fingerprint: window " + windowId);
	// every restart entry is back: the windows that open from now on are new
	if (!result.restartOrphans) restoreUntil = 0;

	// write only what changed (every write overwrites the whole map), in one go
	const writes : [string, Map<unknown, unknown>][] = [];
	STORE_FIELDS.forEach((field, i) => {
		if (result.changed.has(field)) writes.push([STORE_KEYS[i], store[field]]);
	});
	await setLocalStorageMaps(writes);
	if (result.refresh.length > 0) notifyRefresh(result.refresh);
}
