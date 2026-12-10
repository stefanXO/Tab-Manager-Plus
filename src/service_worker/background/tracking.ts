"use strict";

import {livePrints, reconcile, forgetIds, restoreAfterPass, restoreStartWindows, prefacesAfterMatch} from "@helpers/windows"
import type {RestoreState, StoredPrint, StoreKey, WindowStore, WindowSketch} from "@helpers/windows"
import {notifyRefresh} from "@background/actions";
import {canUseWindowValues, readWindowTags, writeWindowTags} from "@background/windowValues";
import {debounce, throttle} from "@helpers/utils";
import {getLocalStorageMap, setLocalStorageMaps, getLocalStorage, setLocalStorage, serialized} from "@helpers/storage";
import * as S from "@strings";
import * as browser from 'webextension-polyfill';

export const cleanupDebounce = debounce(cleanUp, 500);

// A name or color whose window has been gone this long is dropped for good.
// A week: a window that comes back days later (reopened from the history, or
// restored with other tabs than it was closed with) still finds its name
// waiting, see the loose match in helpers/windows.ts. The time only counts
// while the browser runs the hourly cleanup.
const ORPHAN_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

// looks again when the bar of the loose match drops (nextOverlapRetry)
export const MATCH_RETRY_ALARM = "window_match_retry";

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
		const now = Date.now();
		try {
			await browser.storage.session.set({[RESTORE_STATE]: {start: now, until: now + RESTORE_WINDOW, startWindows: []} as RestoreState});
		} catch (e) {
			// without it: no retries on tab changes and no blank start windows
			console.error(e);
		}
	});
}

const STORE_KEYS = [S.windowNames, S.windowColors, S.windowHashes, S.windowOrphaned, S.windowSketches];
const STORE_FIELDS : StoreKey[] = ["names", "colors", "hashes", "orphaned", "sketches"];

// Browser start, kept in storage.session so a restarted worker still knows it
// (the session storage itself ends with the browser); see RestoreState:
// - for RESTORE_WINDOW after the start, while restart entries still wait for
//   their window, tab changes run cleanUp again (retryRestoreMatch, at most
//   once a second however many events come), so a window that session
//   restore is still filling, or a tab that loads late, gets its entry once
//   it matches. Real restores (Chrome on macOS and Windows, 2026-12-06) had
//   every window complete before the worker's first look, so this is a
//   fallback, not the main path. A window whose tabs are not exactly the
//   stored ones waits for the bar of the loose match to drop (overlapBar,
//   lowest after three minutes), hence five minutes.
// - startWindows: every window a cleanUp pass saw within START_GRACE of the
//   start, the ones session restore brought back, also when they arrive a
//   few seconds apart.
const RESTORE_WINDOW = 5 * 60 * 1000;
const RESTORE_STATE = "windowRestoreState";

async function restoreState() : Promise<RestoreState | undefined> {
	try {
		const state = (await browser.storage.session.get(RESTORE_STATE))[RESTORE_STATE] as RestoreState | undefined;
		// a state from before 7.1.0's final form has no start: treat as none
		return state && typeof state.start === "number" ? state : undefined;
	} catch (e) {
		return undefined;
	}
}

// its own throttle, not cleanupDebounce: steady tab events would keep pushing
// a trailing debounce back, and windowCreated's pass with it
const retryCleanUp = throttle(function () {
	cleanUp().catch(function (e) {
		console.error(e);
	});
}, 1000);

export async function retryRestoreMatch() {
	const state = await restoreState();
	if (state && Date.now() < state.until) retryCleanUp();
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
		sketches: await getLocalStorageMap<number, WindowSketch>(S.windowSketches),
	};
	const live = await Promise.all(activewindows.filter((w) => w.id !== undefined).map(livePrints));
	const now = Date.now();
	const before = await restoreState();
	let state = restoreAfterPass(before, now, live.map((w) => w.id));
	if (state !== before) await browser.storage.session.set({[RESTORE_STATE]: state}).catch(function () {});
	// Firefox with the sessions permission: what the windows the store does
	// not know carry in themselves
	const useValues = canUseWindowValues();
	const tagged = useValues ? await readWindowTags(live.filter((w) => !store.names.has(w.id) && !store.colors.has(w.id)).map((w) => w.id)) : new Map();
	const result = reconcile(store, live, now, remove_old, ORPHAN_MAX_AGE, restoreStartWindows(state, now), tagged, state ? state.start : 0);
	for (const windowId of result.refresh) console.log("found " + (tagged.has(windowId) ? "by its own value" : "by its tabs") + ": window " + windowId);
	// write only what changed (every write overwrites the whole map), in one go
	const writes : [string, Map<unknown, unknown>][] = [];
	STORE_FIELDS.forEach((field, i) => {
		if (result.changed.has(field)) writes.push([STORE_KEYS[i], store[field]]);
	});
	await setLocalStorageMaps(writes);

	// every restart entry is back: no more retries on tab changes. Only after
	// the matches are saved: if the worker stops or the write fails before
	// this, the entries are still orphans and the retries must stay on
	if (state && !result.restartOrphans && state.until > 0) {
		await browser.storage.session.set({[RESTORE_STATE]: {...state, until: 0}}).catch(function () {});
	}
	// names still waiting, after a browser start or after their window was
	// closed in this session: the next look is due when the bar of the loose
	// match drops for one of them, also if no tab or window changes until
	// then. The timer covers a worker that stays awake, the alarm one that
	// was stopped (browsers round a short alarm up, to 30 s or a minute).
	// At most three such looks per name, the bar has three steps.
	if (result.retryIn !== undefined) {
		setTimeout(retryCleanUp, result.retryIn);
		try {
			await browser.alarms.create(MATCH_RETRY_ALARM, {when: now + result.retryIn});
		} catch (e) {
			console.error(e);
		}
	}
	if (result.refresh.length > 0) notifyRefresh(result.refresh);
	// a window found by its tabs carries its name from now on
	if (useValues) await writeWindowTags(result.refresh.filter((id) => !tagged.has(id)), store.names, store.colors);
	// Firefox: the name in the window title is gone with the old window, put
	// it back on the windows that just got their name back
	if (IS_FIREFOX) {
		for (const [windowId, preface] of prefacesAfterMatch(result.refresh, store.names)) {
			// the window may have closed since the pass read it
			await browser.windows.update(windowId, {titlePreface: preface}).catch(function () {});
		}
	}
}
