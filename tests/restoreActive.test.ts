"use strict";

// Closing the empty new tab of a restored window (src/helpers/restoreActive.ts),
// against a fake tabs API. Chrome closes the tab at once. Edge refuses until
// the extension has made another tab active; the window must then show the
// tab the saved window had active, not its first tab.
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { tabToShow, closeEmptyTab } from "../src/helpers/restoreActive.ts";
import type { EmptyTabApi, RestoredTab } from "../src/helpers/restoreActive.ts";

const EMPTY = 1;
const WINDOW = 7;

// a window with `ids` and the empty tab, at the end or at `emptyAt`; `edge`: the empty tab only closes
// after an activate call, as in Edge. `calls` records what was asked.
function fakeTabs(ids : number[], opts : { edge? : boolean, refuseAll? : boolean, emptyAt? : number } = {}) {
	const state = { tabs: ids.toSpliced(opts.emptyAt ?? ids.length, 0, EMPTY), active: EMPTY as number | undefined, activated: false, calls: [] as string[] };
	const api : EmptyTabApi = {
		async remove(tabId) {
			state.calls.push("remove " + tabId);
			if (opts.refuseAll || (opts.edge && !state.activated)) throw new Error("Cannot remove NTP tab.");
			state.tabs = state.tabs.filter((id) => id !== tabId);
		},
		async tabIds(windowId) {
			assert.equal(windowId, WINDOW);
			return [...state.tabs];
		},
		async activate(tabId) {
			state.calls.push("activate " + tabId);
			state.activated = true;
			state.active = tabId;
		}
	};
	return { api, state };
}

const restored = (ids : number[], active? : number) : RestoredTab[] => ids.map((id) => ({ id, active: id === active }));

// console.error is expected on the refused removal; keep the test output clean
async function quiet<T>(run : () => Promise<T>) : Promise<T> {
	const original = console.error;
	console.error = () => {};
	try { return await run(); } finally { console.error = original; }
}

describe("tabToShow", () => {
	test("the tab the saved window had active", () => {
		assert.equal(tabToShow(restored([10, 11, 12], 11), [10, 11, 12, EMPTY], EMPTY), 11);
	});
	test("several marked active: the last of them, as the browser ends up", () => {
		assert.equal(tabToShow([{ id: 10, active: true }, { id: 11, active: true }, { id: 12, active: false }], [10, 11, 12, EMPTY], EMPTY), 11);
	});
	test("no tab marked active: the last tab, as in Chrome", () => {
		assert.equal(tabToShow(restored([10, 11, 12]), [10, 11, 12, EMPTY], EMPTY), 12);
	});
	test("the active tab could not be opened: the tab after the empty one, as in Chrome", () => {
		assert.equal(tabToShow(restored([11, 12]), [EMPTY, 11, 12], EMPTY), 11);
		assert.equal(tabToShow(restored([10, 11, 13, 14]), [10, 11, EMPTY, 13, 14], EMPTY), 13);
	});
	test("the active tab is not in the window (closed meanwhile): the last tab", () => {
		assert.equal(tabToShow(restored([10, 11, 12], 11), [10, 12, EMPTY], EMPTY), 12);
	});
	test("nothing restored: the last tab that is there", () => {
		assert.equal(tabToShow([], [20, 21, EMPTY], EMPTY), 21);
	});
	test("the empty tab is gone already: the last tab", () => {
		assert.equal(tabToShow([], [20, 21], EMPTY), 21);
	});
	test("only the empty tab: none", () => {
		assert.equal(tabToShow(restored([10], 10), [EMPTY], EMPTY), undefined);
	});
});

describe("closeEmptyTab", () => {
	test("Chrome: the empty tab closes at once, no tab is touched", async () => {
		const { api, state } = fakeTabs([10, 11, 12]);
		await closeEmptyTab(api, EMPTY, WINDOW, restored([10, 11, 12], 11));
		assert.deepEqual(state.calls, ["remove 1"]);
		assert.deepEqual(state.tabs, [10, 11, 12]);
	});
	test("Edge: the saved active tab is made active, then the empty tab closes", async () => {
		const { api, state } = fakeTabs([10, 11, 12], { edge: true });
		await quiet(() => closeEmptyTab(api, EMPTY, WINDOW, restored([10, 11, 12], 11)));
		assert.deepEqual(state.calls, ["remove 1", "activate 11", "remove 1"]);
		assert.deepEqual(state.tabs, [10, 11, 12]);
		assert.equal(state.active, 11);
	});
	test("Edge, no saved tab was active: the last tab", async () => {
		const { api, state } = fakeTabs([10, 11, 12], { edge: true });
		await quiet(() => closeEmptyTab(api, EMPTY, WINDOW, restored([10, 11, 12])));
		assert.equal(state.active, 12);
		assert.deepEqual(state.tabs, [10, 11, 12]);
	});
	test("Edge, the active saved tab could not be opened: the tab that follows it", async () => {
		const { api, state } = fakeTabs([10, 11, 13, 14], { edge: true, emptyAt: 2 });
		await quiet(() => closeEmptyTab(api, EMPTY, WINDOW, restored([10, 11, 13, 14])));
		assert.equal(state.active, 13);
		assert.deepEqual(state.tabs, [10, 11, 13, 14]);
	});
	test("Edge, one saved tab opened on its own", async () => {
		const { api, state } = fakeTabs([10], { edge: true });
		await quiet(() => closeEmptyTab(api, EMPTY, WINDOW, restored([10])));
		assert.equal(state.active, 10);
		assert.deepEqual(state.tabs, [10]);
	});
	test("no saved tab opened: the empty tab stays, nothing is activated", async () => {
		const { api, state } = fakeTabs([], { edge: true });
		await quiet(() => closeEmptyTab(api, EMPTY, WINDOW, []));
		assert.deepEqual(state.calls, ["remove 1"]);
		assert.deepEqual(state.tabs, [EMPTY]);
	});
	test("a browser that never lets go of the tab: no throw, the saved active tab in front", async () => {
		const { api, state } = fakeTabs([10, 11], { refuseAll: true });
		await quiet(() => closeEmptyTab(api, EMPTY, WINDOW, restored([10, 11], 10)));
		assert.equal(state.active, 10);
		assert.deepEqual(state.tabs, [10, 11, EMPTY]);
	});
});
