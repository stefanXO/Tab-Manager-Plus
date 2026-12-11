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

// What the number on the icon counts (#258): every tab (as before), the tabs
// of the browser window you are in, or the open windows. One of them, never
// two at once: the badge has room for about four characters.
export const BADGE_COUNTS = ["tabs", "window", "windows"] as const;
export type BadgeCount = typeof BADGE_COUNTS[number];

// `tabs` and `windows` are every counted tab and window; `windowTabs` the
// tabs of the browser window you are in, when there is one (without it
// "window" falls back to every tab)
export interface BadgeCounts {
	tabs : number;
	windows : number;
	windowTabs? : number;
}

export function badgeLabel(mode : BadgeCount, c : BadgeCounts) : string {
	if (mode === "windows") return badgeText(c.windows);
	if (mode === "window" && c.windowTabs !== undefined) return badgeText(c.windowTabs);
	return badgeText(c.tabs);
}

// The icon's hover title, with the exact numbers: "45 tabs",
// "12 tabs in this window, 45 tabs in all", "3 windows, 45 tabs"
export function badgeHover(mode : BadgeCount, c : BadgeCounts) : string {
	let text = count(c.tabs, "tab");
	if (mode === "windows") text = count(c.windows, "window") + ", " + text;
	else if (mode === "window" && c.windowTabs !== undefined) text = count(c.windowTabs, "tab") + " in this window, " + text + " in all";
	return ICON_TITLE + ": " + text;
}

function count(n : number, word : string) : string {
	return n + " " + word + (n === 1 ? "" : "s");
}
