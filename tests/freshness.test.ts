"use strict";

// Unit tests for freshness / tabFreshness in src/popup/freshness.ts.
// Run with: npm test  (== node --test tests/)

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { freshness, tabFreshness, nextFreshChange, FreshTimer, FRESH_STEPS, FRESH_GRID_MS } from "../src/popup/freshness.ts";

const NOW = Date.parse("2030-06-01T12:00:00.000Z");
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;

describe("freshness: levels", () => {
	test("steps are 5 min, 1 h, 1 day, 7 days", () => {
		assert.deepEqual([...FRESH_STEPS], [5 * MIN, HOUR, DAY, 7 * DAY]);
	});
	test("4 under 5 minutes", () => {
		assert.equal(freshness(0), 4);
		assert.equal(freshness(3 * MIN), 4);
		assert.equal(freshness(5 * MIN - 1), 4);
	});
	test("3 from 5 minutes to under an hour", () => {
		assert.equal(freshness(5 * MIN), 3);
		assert.equal(freshness(45 * MIN), 3);
		assert.equal(freshness(HOUR - 1), 3);
	});
	test("2 from an hour to under a day", () => {
		assert.equal(freshness(HOUR), 2);
		assert.equal(freshness(20 * HOUR), 2);
		assert.equal(freshness(DAY - 1), 2);
	});
	test("1 from a day to under a week", () => {
		assert.equal(freshness(DAY), 1);
		assert.equal(freshness(6 * DAY), 1);
		assert.equal(freshness(7 * DAY - 1), 1);
	});
	test("0 from a week on", () => {
		assert.equal(freshness(7 * DAY), 0);
		assert.equal(freshness(400 * DAY), 0);
	});
	test("a future timestamp (clock skew) counts as just used", () => {
		assert.equal(freshness(-5 * MIN), 4);
	});
	test("NaN / not a number -> 0", () => {
		assert.equal(freshness(NaN), 0);
		assert.equal(freshness(undefined as unknown as number), 0);
	});
});

describe("tabFreshness", () => {
	test("no lastAccessed -> null (no indicator)", () => {
		assert.equal(tabFreshness(undefined, NOW), null);
		assert.equal(tabFreshness(NaN, NOW), null);
		assert.equal(tabFreshness(0, NOW), null);
	});
	test("level + label from timeAgo", () => {
		assert.deepEqual(tabFreshness(NOW - 3 * MIN, NOW), { level: 4, label: "active 3 minutes ago" });
		assert.deepEqual(tabFreshness(NOW, NOW), { level: 4, label: "active just now" });
		assert.deepEqual(tabFreshness(NOW - 40 * MIN, NOW), { level: 3, label: "active 40 minutes ago" });
		assert.deepEqual(tabFreshness(NOW - 5 * HOUR, NOW), { level: 2, label: "active 5 hours ago" });
		assert.deepEqual(tabFreshness(NOW - 2 * DAY, NOW), { level: 1, label: "active 2 days ago" });
		assert.deepEqual(tabFreshness(NOW - 14 * DAY, NOW), { level: 0, label: "active 2 weeks ago" });
	});
	test("defaults to Date.now()", () => {
		const r = tabFreshness(Date.now() - 2 * MIN);
		assert.equal(r?.level, 4);
	});
});

describe("nextFreshChange", () => {
	test("ms until the soonest level crossing", () => {
		assert.equal(nextFreshChange([NOW - 4 * MIN], NOW), MIN);
		assert.equal(nextFreshChange([NOW - 4 * MIN, NOW - 10 * MIN], NOW), MIN);
		assert.equal(nextFreshChange([NOW - 10 * MIN], NOW), 50 * MIN);
		assert.equal(nextFreshChange([NOW], NOW), 5 * MIN);
	});
	test("a crossing exactly now is already behind: the next one counts", () => {
		assert.equal(nextFreshChange([NOW - 5 * MIN], NOW), 55 * MIN);
	});
	test("null when nothing will change", () => {
		assert.equal(nextFreshChange([], NOW), null);
		assert.equal(nextFreshChange([undefined, 0, NaN], NOW), null);
		assert.equal(nextFreshChange([NOW - 8 * DAY], NOW), null);
	});
});

describe("FreshTimer: one render at the next level change", () => {
	test("fires once the wait is over", (t) => {
		t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });
		let fired = 0;
		const timer = new FreshTimer(() => fired++, 1);
		timer.arm(5 * MIN);
		t.mock.timers.tick(5 * MIN + 49);
		assert.equal(fired, 0);
		t.mock.timers.tick(1);
		assert.equal(fired, 1);
	});
	test("a later wait asked for before a due change keeps the earlier one", (t) => {
		// a header-only render right after a level change, before the timer
		// fired, sees the next step already: the due render must still happen
		t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });
		let fired = 0;
		const timer = new FreshTimer(() => fired++, 1);
		timer.arm(5 * MIN);
		t.mock.timers.tick(5 * MIN + 10);
		timer.arm(HOUR - 5 * MIN - 10);
		t.mock.timers.tick(40);
		assert.equal(fired, 1);
	});
	test("an earlier wait replaces a later one", (t) => {
		t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });
		let fired = 0;
		const timer = new FreshTimer(() => fired++, 1);
		timer.arm(HOUR);
		timer.arm(MIN);
		t.mock.timers.tick(MIN + 50);
		assert.equal(fired, 1);
		t.mock.timers.tick(HOUR);
		assert.equal(fired, 1);
	});
	test("after it fired, the next arm starts fresh; clear() stops it", (t) => {
		t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });
		let fired = 0;
		const timer = new FreshTimer(() => fired++, 1);
		timer.arm(MIN);
		t.mock.timers.tick(MIN + 50);
		timer.arm(HOUR);
		t.mock.timers.tick(HOUR + 50);
		assert.equal(fired, 2);
		timer.arm(MIN);
		timer.clear();
		t.mock.timers.tick(HOUR);
		assert.equal(fired, 2);
	});
	test("a pending deadline already in the past (the machine slept) gives way: render now", (t) => {
		// setTimeout does not count the time asleep, Date.now() does
		t.mock.timers.enable({ apis: ["setTimeout"] });
		let wall = NOW;
		t.mock.method(Date, "now", () => wall);
		let fired = 0;
		const timer = new FreshTimer(() => fired++, 1);
		timer.arm(50 * MIN);
		// 10 min awake, then 60 min asleep: the timer clock moved 10 min
		t.mock.timers.tick(10 * MIN);
		wall += 70 * MIN;
		// a render after waking asks for the next step: the overdue render runs at once
		timer.arm(30 * MIN);
		t.mock.timers.tick(0);
		assert.equal(fired, 1);
		// and the asked wait is armed after it
		timer.arm(30 * MIN);
		t.mock.timers.tick(30 * MIN + 50);
		wall += 30 * MIN + 50;
		assert.equal(fired, 2);
	});
	test("null (no tab will change) leaves a pending render alone", (t) => {
		t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });
		let fired = 0;
		const timer = new FreshTimer(() => fired++, 1);
		timer.arm(MIN);
		timer.arm(null);
		t.mock.timers.tick(MIN + 50);
		assert.equal(fired, 1);
	});
});

describe("FreshTimer: tabs used close together cost one render", () => {
	test("the due time is rounded up to the grid", (t) => {
		t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW + 1234 });
		let fired = 0;
		const timer = new FreshTimer(() => fired++);
		timer.arm(MIN);
		// without the grid it would fire at MIN + 50
		t.mock.timers.tick(MIN + 100);
		assert.equal(fired, 0);
		t.mock.timers.tick(FRESH_GRID_MS);
		assert.equal(fired, 1);
	});
	test("100 tabs 20 ms apart (a restored window): at most 2 renders at the 5 min step, not one per tab", (t) => {
		t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });
		const tabs = Array.from({ length: 100 }, (_, i) => NOW - 2000 + i * 20);
		let fired = 0;
		const timer = new FreshTimer(() => {
			fired++;
			timer.arm(nextFreshChange(tabs, Date.now()));
		});
		timer.arm(nextFreshChange(tabs, Date.now()));
		// in 10 ms steps: one big tick would run every callback at its end time
		t.mock.timers.tick(5 * MIN - 3000);
		for (let i = 0; i < 1500; i++) t.mock.timers.tick(10);
		// without the grid: 34 renders
		assert.ok(fired >= 1 && fired <= 2, "renders: " + fired);
	});
});