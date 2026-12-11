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
	return badgeHover({ tabs: count });
}

// What the icon counts (#258). `tabs` is every counted tab, in all windows.
// `windowTabs` is set with "Count tabs in: This window", while there is a
// browser window you are in: the badge then shows the tabs of that window.
// `windows` is set with "Count windows" on: the number of open windows goes
// before the tab count.
export interface BadgeCounts {
	tabs : number;
	windowTabs? : number;
	windows? : number;
}

const SEPARATOR = "|";
const PLAIN = /^\d+$/;

// The badge text: the tab count, after the window count when that is on
// ("3|45"). The badge fits about four characters, so two plain numbers that
// would not fit with the separator go without it ("3120" for 3 windows and
// 120 tabs, as the report asked); a shortened count ("1.6k") keeps it. The
// hover title always has the exact numbers.
export function badgeLabel(c : BadgeCounts) : string {
	const tabs = badgeText(c.windowTabs !== undefined ? c.windowTabs : c.tabs);
	if (c.windows === undefined) return tabs;
	const windows = badgeText(c.windows);
	const joined = windows + SEPARATOR + tabs;
	if (joined.length > 4 && PLAIN.test(windows) && PLAIN.test(tabs)) return windows + tabs;
	return joined;
}

// The icon's hover title, with every exact number:
// "Tab Manager Plus: 45 tabs", "... 45 tabs in 3 windows",
// "... 12 tabs in this window, 45 tabs in all",
// "... 12 tabs in this window, 45 tabs in 3 windows"
export function badgeHover(c : BadgeCounts) : string {
	let all = count(c.tabs, "tab");
	if (c.windows !== undefined) all += " in " + count(c.windows, "window");
	else if (c.windowTabs !== undefined) all += " in all";
	const parts = c.windowTabs !== undefined ? [count(c.windowTabs, "tab") + " in this window", all] : [all];
	return ICON_TITLE + ": " + parts.join(", ");
}

function count(n : number, word : string) : string {
	return n + " " + word + (n === 1 ? "" : "s");
}
