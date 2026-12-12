"use strict";

// The toolbar badge fits about 4 characters, so a big tab count is cut off.
// Up to 999 the number is shown as it is; 1000 to 9999 as one decimal ("1.6k");
// 10000 and more as whole thousands ("12k"). Always rounded down, so the badge
// never shows more tabs than there are. The exact number goes in the icon's hover title.

const ICON_TITLE = "Tab Manager Plus";

export function badgeText(count : number) : string {
	if (count < 1000) return count + "";
	if (count < 10000) {
		const tenths = Math.floor(count / 100);
		const whole = Math.floor(tenths / 10);
		const decimal = tenths % 10;
		return decimal === 0 ? whole + "k" : whole + "." + decimal + "k";
	}
	return Math.floor(count / 1000) + "k";
}

export function badgeTitle(count : number) : string {
	return badgeHover("tabs", { tabs: count, windows: 0 });
}

// What the number on the icon counts (#258): every tab (as before), the
// tabs of each window on that window's own icon, or the open windows. One
// number, never two: the badge has room for about four characters.
export const BADGE_COUNTS = ["tabs", "window", "windows"] as const;
export type BadgeCount = typeof BADGE_COUNTS[number];

// every counted tab and window
export interface BadgeCounts {
	tabs : number;
	windows : number;
}

// The badge text for the whole browser. With "window" every window gets its
// own (windowBadges); this one only shows where none is set yet, so it is
// empty rather than a number of another window.
export function badgeLabel(mode : BadgeCount, c : BadgeCounts) : string {
	if (mode === "windows") return badgeText(c.windows);
	if (mode === "window") return "";
	return badgeText(c.tabs);
}

// The icon's hover title, with the exact numbers: "45 tabs", "3 windows,
// 45 tabs". With "window" the title is the same in every window (Chrome
// cannot take a title per tab back), so it says what the number counts.
export function badgeHover(mode : BadgeCount, c : BadgeCounts) : string {
	let text = count(c.tabs, "tab");
	if (mode === "windows") text = count(c.windows, "window") + ", " + text;
	else if (mode === "window") text = "the number counts the tabs in this window. " + text + " in " + count(c.windows, "window");
	return ICON_TITLE + ": " + text;
}

function count(n : number, word : string) : string {
	return n + " " + word + (n === 1 ? "" : "s");
}

// "Per window": each window's icon shows the tabs of that window. Firefox
// sets a badge per window (key: the window id); Chrome only per tab, so every
// tab of a window carries its window's count (key: the tab id), and
// switching tabs keeps the number. `tabs` are the counted tabs.
export function windowBadges(tabs : { id? : number, windowId? : number }[], perTab : boolean) : Map<number, string> {
	const perWindow = new Map<number, number>();
	for (const t of tabs) if (t.windowId !== undefined) perWindow.set(t.windowId, (perWindow.get(t.windowId) || 0) + 1);
	const out = new Map<number, string>();
	if (!perTab) {
		for (const [w, n] of perWindow) out.set(w, badgeText(n));
		return out;
	}
	for (const t of tabs) if (t.id !== undefined && t.windowId !== undefined) out.set(t.id, badgeText(perWindow.get(t.windowId)!));
	return out;
}

// The calls that bring the badges set (`have`) to `want`: a changed or new
// text, and null (back to the browser-wide badge) for a key that is no
// longer wanted but still `alive` (a tab or window that is still open; a
// closed one has lost its badge with it).
export function badgeWrites(want : Map<number, string>, have : Map<number, string>, alive : Set<number>) : [number, string | null][] {
	const out : [number, string | null][] = [];
	for (const [k, text] of want) if (have.get(k) !== text) out.push([k, text]);
	for (const k of have.keys()) if (!want.has(k) && alive.has(k)) out.push([k, null]);
	return out;
}
