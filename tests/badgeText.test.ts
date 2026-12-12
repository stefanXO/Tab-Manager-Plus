"use strict";

// The icon badge text for large tab counts (src/helpers/badgeText.ts).
// The report behind it: with more than 999 open tabs the number on the icon was cut off.
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { badgeText, badgeTitle, badgeLabel, badgeHover, badgeWrites, windowBadges } from "../src/helpers/badgeText.ts";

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

describe("badgeTitle", () => {
	test("carries the exact count", () => {
		assert.equal(badgeTitle(1650), "Tab Manager Plus: 1650 tabs");
		assert.equal(badgeTitle(1), "Tab Manager Plus: 1 tab");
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

describe("badgeHover", () => {
	test("the default title is unchanged", () => {
		assert.equal(badgeHover("tabs", { tabs: 45, windows: 3 }), "Tab Manager Plus: 45 tabs");
		assert.equal(badgeHover("tabs", { tabs: 1650, windows: 3 }), badgeTitle(1650));
	});
	test("this window: what the number counts, and every tab", () => {
		assert.equal(badgeHover("window", { tabs: 45, windows: 3 }), "Tab Manager Plus: the number counts the tabs in this window. 45 tabs in 3 windows");
		assert.equal(badgeHover("window", { tabs: 1, windows: 1 }), "Tab Manager Plus: the number counts the tabs in this window. 1 tab in 1 window");
	});
	test("windows: the window count, then the tab count", () => {
		assert.equal(badgeHover("windows", { tabs: 1650, windows: 3 }), "Tab Manager Plus: 3 windows, 1650 tabs");
		assert.equal(badgeHover("windows", { tabs: 1, windows: 1 }), "Tab Manager Plus: 1 window, 1 tab");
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
