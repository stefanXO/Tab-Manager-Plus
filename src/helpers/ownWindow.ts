"use strict";

// Tab Manager Plus's own window: a window whose only tab is Tab Manager Plus
// itself (the pop-out window, or an own tab alone in a window). The setting
// "Hide Tab Manager Plus's own window" (hideOwnWindow, on by default) leaves
// it out of the list: it holds nothing to manage.

interface TabLike { url? : string, pendingUrl? : string }
interface WindowLike { tabs? : TabLike[] }

// is this tab Tab Manager Plus? `page` is the extension's popup.html url; the
// own tab is the bare page, the pop-out window carries a query
export function isOwnPage(url : string | undefined, page : string) : boolean {
	if (!url || !page || !url.startsWith(page)) return false;
	const rest = url.slice(page.length);
	return rest === "" || rest[0] === "?" || rest[0] === "#";
}

export function isOwnWindow(window : WindowLike, page : string) : boolean {
	const tabs = window.tabs || [];
	return tabs.length === 1 && isOwnPage(tabs[0].url || tabs[0].pendingUrl, page);
}

// the windows the list shows
export function shownWindows<W extends WindowLike>(windows : W[], page : string, hideOwnWindow : boolean) : W[] {
	return hideOwnWindow ? windows.filter((w) => !isOwnWindow(w, page)) : windows;
}

// The toolbar badge's number: every open tab, less the tabs of Tab Manager
// Plus's own windows while they are hidden from the list
export function countedTabs(tabs : (TabLike & { windowId? : number })[], page : string, hideOwnWindow : boolean) : number {
	return countedTabList(tabs, page, hideOwnWindow).length;
}

// the tabs countedTabs counts
export function countedTabList<T extends TabLike & { windowId? : number }>(tabs : T[], page : string, hideOwnWindow : boolean) : T[] {
	if (!hideOwnWindow) return tabs;
	const perWindow = new Map<number | undefined, number>();
	for (const t of tabs) perWindow.set(t.windowId, (perWindow.get(t.windowId) || 0) + 1);
	return tabs.filter((t) => !(perWindow.get(t.windowId) === 1 && isOwnPage(t.url || t.pendingUrl, page)));
}

// The toolbar badge's window count ("The icon counts: Windows"): the windows that hold
// a counted tab, so Tab Manager Plus's own window goes with the tab count
export function countedWindows(tabs : { windowId? : number }[]) : number {
	return new Set(tabs.map((t) => t.windowId)).size;
}

// The browser window the badge counts with "The icon counts: This window": the
// browser's last focused normal window, unless that is Tab Manager Plus's own
// window. undefined: ask lastActiveBrowserWindow (Firefox answers with the
// pop-out window itself, and the own window is never the one you are in).
export function focusedBrowserWindow(last : (WindowLike & { id? : number, type? : string }) | undefined, page : string) : number | undefined {
	if (!last || last.id === undefined || (last.type && last.type !== "normal") || isOwnWindow(last, page)) return undefined;
	return last.id;
}

// The browser window "Close current Tab" means in the pop-out window, when
// the browser cannot be asked for it (Firefox answers getLastFocused with the
// pop-out window itself): the browser window that had the focus last, by the
// worker's record of when each window was active (windowLastActive). Never
// Tab Manager Plus's own window, and no guess: a window that never had the
// focus has no record, and without any record there is no current window.
export function lastActiveBrowserWindow<W extends WindowLike & { id? : number, type? : string }>(windows : W[], lastActive : Map<number, number>, page : string) : W | undefined {
	let best : W | undefined, at = -Infinity;
	for (const w of windows) {
		if (w.id === undefined || (w.type && w.type !== "normal") || isOwnWindow(w, page)) continue;
		const t = lastActive.get(w.id);
		if (typeof t === "number" && t > at) { best = w; at = t; }
	}
	return best;
}
