"use strict";

// Unit tests for tabs that come back asleep (src/helpers/asleep.ts)

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { comeAsleep, readyToSleep, canStartAsleep, Sleeper, SLEEP_FROM, TITLE_WAIT_MS, WATCH_MS } from "../src/helpers/asleep.ts";
import type { ComingTab, LoadingTab } from "../src/helpers/asleep.ts";

const many = (n : number, first : ComingTab = {}) : ComingTab[] => [first, ...Array.from({ length: n - 1 }, () => ({}))];

describe("which tabs come back asleep", () => {
	test("from five on, the open ones counted, all but the active and the pinned ones; fewer stay awake", () => {
		assert.deepEqual(comeAsleep([{}, { active: true }, { pinned: true }], true, SLEEP_FROM - 3), [true, false, false]);
		assert.deepEqual(comeAsleep([{}], true, 50), [true]);
		assert.deepEqual(comeAsleep([{}, {}], true, SLEEP_FROM - 3), [false, false]);
		assert.deepEqual(comeAsleep(many(SLEEP_FROM, { active: true }), true, 0), [false, ...Array(SLEEP_FROM - 1).fill(true)]);
		assert.equal(comeAsleep(many(SLEEP_FROM, { pinned: true }), true, 0)[0], false);
		assert.deepEqual(comeAsleep(many(SLEEP_FROM - 1), true, 0), Array(SLEEP_FROM - 1).fill(false));
	});

	test("a tab that was asleep, whatever their number; never the active one; with the setting off none", () => {
		assert.deepEqual(comeAsleep([{ discarded: true }, { discarded: true, pinned: true }, { discarded: true, active: true }, {}], true, 0), [true, true, false, false]);
		assert.equal(comeAsleep([{ discarded: true }, ...many(20)], false, 50).includes(true), false);
	});

	test("Firefox makes web pages asleep, nothing else", () => {
		assert.deepEqual(["https://a.test/", "HTTP://a.test", "about:blank", "file:///c:/a", "", undefined].map(canStartAsleep), [true, true, false, false, false, false]);
	});
});

describe("when a loading tab can sleep", () => {
	test("with its address and its own title, or when it has loaded", () => {
		const url = "https://www.a.test/page/";
		assert.equal(readyToSleep({ url: "", title: "" }), false);
		assert.equal(readyToSleep({ url, title: "" }), false);
		// the address as the title, as the browsers show it until the title comes
		for (const title of [url, "a.test/page", "www.a.test/page/", "https://www.a.test/page"]) assert.equal(readyToSleep({ url, title }), false, title);
		assert.equal(readyToSleep({ url, title: "A page" }), true);
		assert.equal(readyToSleep({ url, title: "a.test/page", status: "complete" }), true);
		assert.equal(readyToSleep({ url: "about:blank", title: "New Tab", status: "complete" }), false);
	});

	test("when its title is known: with that one, not with one the page shows before it", () => {
		const url = "https://a.test/";
		assert.equal(readyToSleep({ url, title: "Loading", status: "complete" }, "My document"), false);
		assert.equal(readyToSleep({ url, title: "My document" }, "My document"), true);
		// noted before its title came: the address says nothing
		assert.equal(readyToSleep({ url, title: "A" }, "a.test"), true);
	});
});

describe("the sleeper", () => {
	const make = (tabs : Record<number, LoadingTab>, again = true) => {
		const slept : number[] = [];
		const sleeper = new Sleeper({
			get: async (id) => { if (!tabs[id]) throw new Error("no tab"); return tabs[id]; },
			discard: async (id) => { slept.push(id); if (id === 9) throw new Error("refused"); },
		}, again);
		return { sleeper, slept };
	};
	const url = "https://a.test/";

	test("a tab that is ready sleeps at once, one that loads when its title comes, once", async () => {
		const { sleeper, slept } = make({ 1: { url, title: "A" }, 2: { url: "" } });
		await sleeper.add(1);
		await sleeper.add(2);
		assert.deepEqual(slept, [1]);
		await sleeper.updated(2, { url });
		assert.deepEqual(slept, [1]);
		await sleeper.updated(2, { url, title: "B" });
		await sleeper.updated(2, { url, title: "B2", discarded: true });
		assert.deepEqual(slept, [1, 2]);
	});

	test("the tab the user went to, a closed one, and tabs nobody asked for stay awake", async () => {
		const { sleeper, slept } = make({ 1: { url: "" }, 3: { url: "" }, 9: { url, title: "A" } });
		await sleeper.add(1);
		await sleeper.updated(1, { url, title: "A", active: true });
		await sleeper.updated(1, { url, title: "A" });
		await sleeper.add(2);
		await sleeper.add(3);
		sleeper.drop(3);
		await sleeper.updated(3, { url, title: "A" });
		await sleeper.updated(4, { url, title: "A" });
		assert.deepEqual(slept, []);
	});

	test("a tab the browser wakes again by itself sleeps again, also with a new id; once", async () => {
		const slept : number[] = [];
		const sleeper = new Sleeper({ get: async () => ({ url, title: "A" }), discard: async (id) => { slept.push(id); return { id: id + 100 }; } }, true);
		await sleeper.add(1);
		await sleeper.updated(101, { url, title: "A", discarded: true });
		await sleeper.updated(1, { url, title: "A" });
		assert.deepEqual(slept, [1]);
		for (let i = 0; i < 4; i++) for (const id of [101, 201, 301]) await sleeper.updated(id, { url, title: "A" });
		assert.deepEqual(slept, [1, 101]);
	});

	test("where the browser wakes none itself (Firefox) a tab that wakes stays awake, made asleep or put to sleep", async () => {
		const { sleeper, slept } = make({ 1: { url, title: "A", discarded: true }, 2: { url, title: "B" } }, false);
		await sleeper.add(1);
		await sleeper.add(2);
		for (const id of [1, 2]) await sleeper.updated(id, { url, title: "A" });
		assert.deepEqual(slept, [2]);
	});

	test("asleep, then used: it stays awake; and nobody watches after the time is over", async (t) => {
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const { sleeper, slept } = make({ 1: { url, title: "A" }, 2: { url, title: "B" } });
		await sleeper.add(1);
		await sleeper.updated(1, { url, title: "A", active: true });
		await sleeper.updated(1, { url, title: "A" });
		await sleeper.add(2);
		t.mock.timers.tick(TITLE_WAIT_MS);
		await new Promise((r) => setImmediate(r));
		t.mock.timers.tick(WATCH_MS);
		slept.length = 0;
		await sleeper.updated(2, { url, title: "B" });
		assert.deepEqual(slept, []);
	});

	test("a page that never shows the known title sleeps when the time is over, counted from its server's answer", async (t) => {
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const tabs : Record<number, LoadingTab> = { 1: { url: "" } };
		const { sleeper, slept } = make(tabs);
		await sleeper.add(1, "Inbox (3)");
		// a slow server
		t.mock.timers.tick(3 * WATCH_MS);
		await new Promise((r) => setImmediate(r));
		tabs[1] = { url, title: "Loading" };
		await sleeper.updated(1, tabs[1]);
		tabs[1] = { url, title: "Inbox (4)", status: "complete" };
		await sleeper.updated(1, tabs[1]);
		t.mock.timers.tick(TITLE_WAIT_MS - 1);
		await new Promise((r) => setImmediate(r));
		assert.deepEqual(slept, []);
		t.mock.timers.tick(1);
		await new Promise((r) => setImmediate(r));
		assert.deepEqual(slept, [1]);
		// and is let go of in the end
		t.mock.timers.tick(WATCH_MS);
		await sleeper.updated(1, tabs[1]);
		assert.deepEqual(slept, [1]);
	});

	test("a tab the user went to and left again stays awake; one the browser made active for a moment does not", async () => {
		const tabs : Record<number, LoadingTab> = { 1: { url: "", active: false }, 2: { url: "" } };
		const { sleeper, slept } = make(tabs);
		await sleeper.add(1);
		await sleeper.add(2);
		tabs[1].active = true;
		await sleeper.visited(1);
		await sleeper.visited(2);
		for (const id of [1, 2]) await sleeper.updated(id, { url, title: "A" });
		assert.deepEqual(slept, [2]);
	});

	test("while the browser is asked, news of the tab asks no second time; a tab let go of runs no timer", async (t) => {
		const cleared = t.mock.method(globalThis, "clearTimeout");
		let done = () => {};
		const slept : number[] = [];
		const sleeper = new Sleeper({ get: async () => ({ url, title: "A" }), discard: (id) => { slept.push(id); return new Promise((r) => { done = () => r(undefined); }); } }, true);
		const first = sleeper.add(1);
		await new Promise((r) => setImmediate(r));
		await sleeper.updated(1, { url, title: "A" });
		assert.deepEqual(slept, [1]);
		done();
		await first;
		sleeper.drop(1);
		assert.equal(cleared.mock.callCount(), 1);
	});

	test("a page without a title is waited for only so long; one without an address stays awake", async (t) => {
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const { sleeper, slept } = make({ 1: { url, title: "a.test" }, 2: { url: "" } });
		await sleeper.add(1);
		await sleeper.add(2);
		t.mock.timers.tick(TITLE_WAIT_MS);
		await new Promise((r) => setImmediate(r));
		t.mock.timers.tick(WATCH_MS);
		assert.deepEqual(slept, [1]);
		// its server answers at last
		await sleeper.updated(2, { url });
		assert.deepEqual(slept, [1]);
		await sleeper.updated(2, { url, title: "B" });
		assert.deepEqual(slept, [1, 2]);
	});
});
