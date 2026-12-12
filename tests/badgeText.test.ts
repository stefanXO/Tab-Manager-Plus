"use strict";

// The icon badge text for large tab counts (src/helpers/badgeText.ts).
// The report behind it: with more than 999 open tabs the number on the icon was cut off.
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { badgeText, badgeLabel, badgeHover, badgeStats, badgeWrites, windowBadges } from "../src/helpers/badgeText.ts";

describe("badgeText", () => {
	test("up to 999 is the plain number", () => {
		assert.equal(badgeText(0), "0");
		assert.equal(badgeText(1), "1");
		assert.equal(badgeText(999), "999");
	});

	test("1000 to 9999 has one decimal, rounded down, without a trailing .0", () => {
		assert.equal(badgeText(1000), "1k");
		assert.equal(badgeText(1049), "1k");
		assert.equal(badgeText(1050), "1k");
		assert.equal(badgeText(1100), "1.1k");
		assert.equal(badgeText(1650), "1.6k");
		assert.equal(badgeText(9999), "9.9k");
	});

	test("10000 and more is whole thousands, rounded down", () => {
		assert.equal(badgeText(10000), "10k");
		assert.equal(badgeText(12345), "12k");
		assert.equal(badgeText(99999), "99k");
		assert.equal(badgeText(100000), "100k");
		assert.equal(badgeText(123456), "123k");
	});

	test("never shows more than the real count", () => {
		for (let n = 0; n <= 200000; n += 7) {
			const text = badgeText(n);
			const shown = text.endsWith("k") ? parseFloat(text) * 1000 : parseInt(text, 10);
			assert.ok(shown <= n, n + " shown as " + text);
		}
	});

	test("fits four characters", () => {
		for (let n = 0; n <= 1000000; n += 13) assert.ok(badgeText(n).length <= 4, n + "");
	});
});

// #258: the icon counts all tabs, each window's own tabs, or the windows
describe("badgeLabel", () => {
	const c = { tabs: 1650, windows: 3 };
	test("all tabs: as badgeText, the default", () => {
		assert.equal(badgeLabel("tabs", c), "1.6k");
		assert.equal(badgeLabel("tabs", { tabs: 45, windows: 2 }), "45");
	});
	test("this window: no browser-wide number, each window has its own", () => {
		assert.equal(badgeLabel("window", c), "");
	});
	test("windows: only the window count, never both numbers", () => {
		assert.equal(badgeLabel("windows", c), "3");
		assert.equal(badgeLabel("windows", { tabs: 0, windows: 0 }), "0");
		assert.equal(badgeLabel("windows", { tabs: 99999, windows: 1234 }), "1.2k");
	});
});

describe("badgeStats", () => {
	test("counts per window, asleep, pinned, sound, muted, incognito, duplicates", () => {
		const tabs = [
			{ id: 1, windowId: 1, url: "https://a.test/", discarded: true, pinned: true },
			{ id: 2, windowId: 1, url: "https://a.test/", audible: true },
			{ id: 3, windowId: 2, url: "https://b.test/", mutedInfo: { muted: true } },
			{ id: 4, windowId: 2, url: "https://c.test/", discarded: true },
			{ id: 5, windowId: 2, url: "https://a.test/" },
			{ id: 6, windowId: 3, url: "https://d.test/", incognito: true },
		];
		assert.deepEqual(badgeStats(tabs), {
			tabs: 6, windows: 3, perWindow: [3, 2, 1],
			asleep: 2, pinned: 1, audible: 1, muted: 1, incognito: 1, duplicates: 2
		});
	});
	test("no tabs", () => {
		assert.deepEqual(badgeStats([]), { tabs: 0, windows: 0, perWindow: [], asleep: 0, pinned: 0, audible: 0, muted: 0, incognito: 0, duplicates: 0 });
	});
});

describe("badgeHover", () => {
	const zero = { asleep: 0, pinned: 0, audible: 0, muted: 0, incognito: 0, duplicates: 0 };
	const s = { tabs: 45, windows: 3, perWindow: [24, 15, 6], asleep: 6, pinned: 3, audible: 1, muted: 0, incognito: 4, duplicates: 2 };
	test("Chrome: three short lines, no name (Chrome shows it above the title)", () => {
		assert.equal(badgeHover("window", s), [
			"45 tabs in 3 windows, largest 24",
			"6 asleep · 3 pinned · 1 playing sound · 2 duplicates · 4 incognito",
			"Number on the icon: the tabs of each window"].join("\n"));
	});
	test("no list of every window, however many there are", () => {
		const many = { tabs: 130, windows: 9, perWindow: [45, 28, 13, 12, 10, 8, 8, 4, 2], ...zero };
		assert.equal(badgeHover("tabs", many), "130 tabs in 9 windows, largest 45\nNumber on the icon: all tabs");
	});
	test("the last line says what the number counts", () => {
		assert.match(badgeHover("tabs", s), /\nNumber on the icon: all tabs$/);
		assert.match(badgeHover("windows", s), /\nNumber on the icon: windows$/);
	});
	test("one window: no largest; nothing special: no details line", () => {
		assert.equal(badgeHover("tabs", { tabs: 1, windows: 1, perWindow: [1], ...zero }),
			"1 tab in 1 window\nNumber on the icon: all tabs");
	});
	test("Firefox: starts with the name (it shows the title alone) and says private", () => {
		assert.equal(badgeHover("tabs", { ...s, ...zero, incognito: 2 }, true),
			"Tab Manager Plus\n45 tabs in 3 windows, largest 24\n2 private\nNumber on the icon: all tabs");
	});
	test("one duplicate", () => {
		assert.match(badgeHover("tabs", { ...s, ...zero, duplicates: 1 }), /\n1 duplicate\n/);
	});
});

describe("windowBadges", () => {
	// one window with 6 tabs, one with 24: the example from the review
	const tabs = [
		...Array.from({ length: 6 }, (_, i) => ({ id: 100 + i, windowId: 1 })),
		...Array.from({ length: 24 }, (_, i) => ({ id: 200 + i, windowId: 2 })),
	];
	test("Firefox: one badge per window", () => {
		assert.deepEqual([...windowBadges(tabs, false)], [[1, "6"], [2, "24"]]);
	});
	test("Chrome: every tab carries its window's count, so switching tabs keeps it", () => {
		const m = windowBadges(tabs, true);
		assert.equal(m.size, 30);
		assert.equal(m.get(100), "6");
		assert.equal(m.get(105), "6");
		assert.equal(m.get(200), "24");
		assert.equal(m.get(223), "24");
	});
	test("a big window gets the short form", () => {
		const big = Array.from({ length: 1650 }, (_, i) => ({ id: i, windowId: 7 }));
		assert.equal(windowBadges(big, false).get(7), "1.6k");
	});
	test("no tabs, no badges", () => {
		assert.equal(windowBadges([], true).size, 0);
	});
});

describe("badgeWrites", () => {
	const m = (o : Record<number, string>) => new Map(Object.entries(o).map(([k, v]) => [Number(k), v] as [number, string]));
	test("only what changed is written", () => {
		assert.deepEqual(badgeWrites(m({ 1: "6", 2: "24" }), m({ 1: "6", 2: "23" }), new Set([1, 2])), [[2, "24"]]);
		assert.deepEqual(badgeWrites(m({ 1: "6" }), m({ 1: "6" }), new Set([1])), []);
	});
	test("a new key is written", () => {
		assert.deepEqual(badgeWrites(m({ 1: "6", 3: "1" }), m({ 1: "6" }), new Set([1, 3])), [[3, "1"]]);
	});
	test("a key no longer wanted goes back to the browser-wide badge, unless it is closed", () => {
		assert.deepEqual(badgeWrites(m({}), m({ 1: "6", 2: "24" }), new Set([1])), [[1, null]]);
	});
});
