"use strict";

import { findDuplicates } from "../popup/duplicates.ts";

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

// What the icon's hover title tells (helpers/badgeText.ts badgeHover): every
// count the worker knows from the open tabs, without asking for more.
export interface BadgeStats extends BadgeCounts {
	// the tabs of each window, the largest first
	perWindow : number[];
	asleep : number;
	pinned : number;
	audible : number;
	muted : number;
	incognito : number;
	// copies of a tab with the same url, as Highlight Duplicates counts them
	duplicates : number;
}

export interface StatTab {
	id? : number;
	windowId? : number;
	url? : string;
	lastAccessed? : number;
	discarded? : boolean;
	pinned? : boolean;
	audible? : boolean;
	mutedInfo? : { muted : boolean };
	incognito? : boolean;
}

// the stats of the counted tabs
export function badgeStats(tabs : StatTab[]) : BadgeStats {
	const perWindow = new Map<number | undefined, number>();
	let asleep = 0, pinned = 0, audible = 0, muted = 0, incognito = 0;
	for (const t of tabs) {
		perWindow.set(t.windowId, (perWindow.get(t.windowId) || 0) + 1);
		if (t.discarded) asleep++;
		if (t.pinned) pinned++;
		if (t.audible) audible++;
		if (t.mutedInfo && t.mutedInfo.muted) muted++;
		if (t.incognito) incognito++;
	}
	return {
		tabs: tabs.length, windows: perWindow.size,
		perWindow: [...perWindow.values()].sort((a, b) => b - a),
		asleep, pinned, audible, muted, incognito,
		duplicates: findDuplicates(tabs).duplicates.size
	};
}

const PER_WINDOW_SHOWN = 10;
const NUMBER_SHOWS : Record<BadgeCount, string> = {
	tabs: "all tabs",
	window: "the tabs of each window",
	windows: "windows"
};

// The icon's hover title: one for every window (Chrome cannot take a title
// per tab back, so it is not set per window), on a few lines:
//   Tab Manager Plus
//   45 tabs in 3 windows
//   Per window: 24, 15, 6
//   6 asleep · 3 pinned · 1 playing sound · 2 duplicates · 4 incognito
//   Number on the icon: the tabs of each window
// The per-window line only with more than one window, a detail only when it
// is not 0. `privateWord`: what the browser calls its private windows.
export function badgeHover(mode : BadgeCount, s : BadgeStats, privateWord = "incognito") : string {
	const lines = [ICON_TITLE, count(s.tabs, "tab") + " in " + count(s.windows, "window")];
	if (s.perWindow.length > 1) {
		const shown = s.perWindow.slice(0, PER_WINDOW_SHOWN).join(", ");
		lines.push("Per window: " + shown + (s.perWindow.length > PER_WINDOW_SHOWN ? ", ..." : ""));
	}
	const details = [
		[s.asleep, "asleep"], [s.pinned, "pinned"], [s.audible, "playing sound"], [s.muted, "muted"],
		[s.duplicates, s.duplicates === 1 ? "duplicate" : "duplicates"], [s.incognito, privateWord]
	].filter(([n]) => (n as number) > 0).map(([n, word]) => n + " " + word);
	if (details.length) lines.push(details.join(" · "));
	lines.push("Number on the icon: " + NUMBER_SHOWS[mode]);
	return lines.join("\n");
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
