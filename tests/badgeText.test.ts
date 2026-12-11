"use strict";

// The icon badge text for large tab counts (src/helpers/badgeText.ts).
// The report behind it: with more than 999 open tabs the number on the icon was cut off.
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { badgeText, badgeTitle, badgeLabel, badgeHover } from "../src/helpers/badgeText.ts";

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

// #258: count the tabs of the current window only, and the window count
describe("badgeLabel", () => {
	test("by default the tab count of every window, as badgeText", () => {
		assert.equal(badgeLabel({ tabs: 45 }), "45");
		assert.equal(badgeLabel({ tabs: 1650 }), "1.6k");
	});

	test("this window: its own tab count", () => {
		assert.equal(badgeLabel({ tabs: 45, windowTabs: 12 }), "12");
		assert.equal(badgeLabel({ tabs: 5000, windowTabs: 0 }), "0");
	});

	test("with the window count: windows, a line, tabs", () => {
		assert.equal(badgeLabel({ tabs: 45, windows: 3 }), "3|45");
		assert.equal(badgeLabel({ tabs: 1, windows: 1 }), "1|1");
		assert.equal(badgeLabel({ tabs: 45, windowTabs: 7, windows: 3 }), "3|7");
	});

	test("two plain numbers that do not fit four characters lose the line", () => {
		assert.equal(badgeLabel({ tabs: 120, windows: 3 }), "3120");
		assert.equal(badgeLabel({ tabs: 99, windows: 12 }), "1299");
		assert.equal(badgeLabel({ tabs: 99, windows: 3 }), "3|99");
	});

	test("a shortened count keeps the line, so 1.6k is not read as part of the window count", () => {
		assert.equal(badgeLabel({ tabs: 1650, windows: 3 }), "3|1.6k");
	});
});

describe("badgeHover", () => {
	test("the default title is unchanged", () => {
		assert.equal(badgeHover({ tabs: 45 }), "Tab Manager Plus: 45 tabs");
		assert.equal(badgeHover({ tabs: 1650 }), badgeTitle(1650));
	});

	test("this window: both counts", () => {
		assert.equal(badgeHover({ tabs: 45, windowTabs: 12 }), "Tab Manager Plus: 12 tabs in this window, 45 tabs in all");
		assert.equal(badgeHover({ tabs: 1, windowTabs: 1 }), "Tab Manager Plus: 1 tab in this window, 1 tab in all");
	});

	test("the window count, exact", () => {
		assert.equal(badgeHover({ tabs: 1650, windows: 3 }), "Tab Manager Plus: 1650 tabs in 3 windows");
		assert.equal(badgeHover({ tabs: 1, windows: 1 }), "Tab Manager Plus: 1 tab in 1 window");
		assert.equal(badgeHover({ tabs: 45, windowTabs: 12, windows: 3 }), "Tab Manager Plus: 12 tabs in this window, 45 tabs in 3 windows");
	});
});
