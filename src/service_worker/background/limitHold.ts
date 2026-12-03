"use strict";

// The windows Tab Manager itself is putting tabs into right now: a saved
// window opening tab by tab (windows.ts createWindowWithSessionTabs), saved
// tabs dropped into an open window (tabs.ts openSavedTabs). The browser
// reports each of those tabs as created, and the tab limit must leave them
// alone: the user put them there (helpers/tabLimit.ts, `held`).
// Counted, so two drops into one window at once let it go after the second.
// Lost with the worker, like the work that holds a window.
// Unit tested in tests/limitHold.test.ts.

const held = new Map<number, number>();

export function holdWindow(windowId : number) : void {
	held.set(windowId, (held.get(windowId) ?? 0) + 1);
}

export function releaseWindow(windowId : number) : void {
	const holds = held.get(windowId);
	if (holds === undefined) return;
	if (holds > 1) held.set(windowId, holds - 1);
	else held.delete(windowId);
}

export function isHeld(windowId : number) : boolean {
	return held.has(windowId);
}
