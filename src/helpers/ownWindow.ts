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
	if (!hideOwnWindow) return tabs.length;
	const perWindow = new Map<number | undefined, number>();
	for (const t of tabs) perWindow.set(t.windowId, (perWindow.get(t.windowId) || 0) + 1);
	return tabs.filter((t) => !(perWindow.get(t.windowId) === 1 && isOwnPage(t.url || t.pendingUrl, page))).length;
}
