"use strict";

// Tab groups helper: pure plans, colours, and calls that do nothing when the
// browser has no tab groups API. Run with: npm test

import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
	groupRuns, dropRegroup, savedGroups, restorePlan, nextColor, groupLabel, groupsAvailable,
	loadGroups, regroupMoved, groupNew, groupInto, ungroupAll, updateGroup,
	type TabGroup, type SavedTabGroup,
} from "../src/helpers/tabGroups.ts";

const g = (id : number, extra : Partial<TabGroup> = {}) : TabGroup =>
	({ id, windowId: 1, title: "T" + id, color: "blue", collapsed: false, ...extra });

const globals = globalThis as Record<string, unknown>;
afterEach(() => { delete globals.chrome; delete globals.browser; });

describe("groupRuns", () => {
	test("finds each run of grouped tabs", () => {
		const groups = new Map([[5, g(5)], [7, g(7)]]);
		const tabs = [{ groupId: -1 }, { groupId: 5 }, { groupId: 5 }, { groupId: 7 }, { groupId: -1 }];
		assert.deepEqual(groupRuns(tabs, groups), [
			{ group: g(5), start: 1, end: 3 },
			{ group: g(7), start: 3, end: 4 },
		]);
	});
	test("a group that is not in the map makes no run", () => {
		assert.deepEqual(groupRuns([{ groupId: 9 }, {}], new Map()), []);
	});
});

describe("dropRegroup", () => {
	test("a tab dropped between two tabs of one group joins it", () => {
		const r = dropRegroup([{ id: 1, groupId: 1 }, { id: 2, groupId: -1 }, { id: 3, groupId: 1 }], new Set([2]));
		assert.deepEqual([...r.join], [[1, [2]]]);
		assert.deepEqual(r.leave, []);
	});
	test("a grouped tab that landed at the edge of its group leaves", () => {
		const r = dropRegroup([{ id: 1, groupId: 1 }, { id: 2, groupId: 1 }, { id: 3 }], new Set([2]));
		assert.equal(r.join.size, 0);
		assert.deepEqual(r.leave, [2]);
	});
	test("a grouped tab dropped before another group leaves", () => {
		const r = dropRegroup([{ id: 2, groupId: 2 }, { id: 1, groupId: 1 }], new Set([2]));
		assert.equal(r.join.size, 0);
		assert.deepEqual(r.leave, [2]);
	});
	test("nothing moved gives nothing to do", () => {
		const r = dropRegroup([{ id: 1, groupId: 1 }], new Set());
		assert.equal(r.join.size, 0);
		assert.deepEqual(r.leave, []);
	});
});

describe("savedGroups", () => {
	test("keeps only the groups that tabs use", () => {
		const groups = new Map([[5, g(5, { windowId: 3 })], [7, g(7)]]);
		assert.deepEqual(savedGroups([{ groupId: 5 }, { groupId: -1 }], groups),
			[{ id: 5, title: "T5", color: "blue", collapsed: false }]);
	});
	test("no groups gives an empty list", () => {
		assert.deepEqual(savedGroups([{ groupId: -1 }, {}], new Map([[5, g(5)]])), []);
	});
});

describe("restorePlan", () => {
	const saved : SavedTabGroup = { id: 3, title: "A", color: "red", collapsed: true };
	test("lists the positions of each saved group", () => {
		assert.deepEqual(restorePlan([{ groupId: 3 }, {}, { groupId: 3 }], [saved]), [{ group: saved, positions: [0, 2] }]);
	});
	test("no saved groups gives an empty plan", () => {
		assert.deepEqual(restorePlan([{ groupId: 3 }], undefined), []);
	});
	test("a group id without a saved group is ignored", () => {
		assert.deepEqual(restorePlan([{ groupId: 4 }], [saved]), []);
	});
});

test("colours and labels", () => {
	assert.equal(nextColor("orange"), "grey");
	assert.equal(nextColor("grey"), "blue");
	assert.equal(groupLabel({ title: "" }), "Unnamed group");
	assert.equal(groupLabel({ title: "Work" }), "Work");
});

describe("without the API", () => {
	test("nothing is available and calls do nothing", async () => {
		globals.chrome = { tabs: {} };
		assert.equal(groupsAvailable(), false);
		assert.equal((await loadGroups()).size, 0);
		await regroupMoved(1, new Set([2]));
	});
	test("no browser objects at all", async () => {
		assert.equal(groupsAvailable(), false);
		assert.equal((await loadGroups()).size, 0);
	});
});

describe("with the API", () => {
	test("groupNew asks the browser for a new group in the window", async () => {
		const calls : unknown[] = [];
		globals.chrome = {
			tabGroups: {},
			tabs: { group: async (o : unknown) => { calls.push(o); return 12; } },
		};
		assert.equal(await groupNew([4, 5], 9), 12);
		assert.deepEqual(calls, [{ tabIds: [4, 5], createProperties: { windowId: 9 } }]);
	});
	test("regroupMoved ungroups first, then joins", async () => {
		const log : string[] = [];
		globals.chrome = {
			tabGroups: {},
			tabs: {
				query: async () => [{ id: 3, groupId: 1, index: 2 }, { id: 1, groupId: 1, index: 0 }, { id: 2, groupId: -1, index: 1 }, { id: 4, groupId: 2, index: 3 }, { id: 5, groupId: 2, index: 4 }, { id: 6, groupId: 2, index: 5 }],
				ungroup: async (ids : number[]) => { log.push("ungroup " + ids); },
				group: async (o : { tabIds : number[]; groupId : number }) => { log.push("group " + o.tabIds + " " + o.groupId); },
			},
		};
		await regroupMoved(1, new Set([2, 6]));
		assert.deepEqual(log, ["ungroup 6", "group 2 1"]);
	});
	test("loadGroups, updateGroup, groupInto and ungroupAll", async () => {
		const log : unknown[] = [];
		globals.browser = {
			tabGroups: {
				query: async () => [{ id: 5, windowId: 1, title: "x", color: "cyan", collapsed: true }],
				update: async (id : number, p : unknown) => { log.push(["update", id, p]); },
			},
			tabs: {
				group: async (o : unknown) => { log.push(["group", o]); },
				ungroup: async (ids : number[]) => { log.push(["ungroup", ids]); },
			},
		};
		assert.deepEqual([...await loadGroups()], [[5, { id: 5, windowId: 1, title: "x", color: "cyan", collapsed: true }]]);
		await updateGroup(5, { title: "y" });
		await groupInto([1], 5);
		await ungroupAll(5, [1, 2]);
		assert.deepEqual(log, [["update", 5, { title: "y" }], ["group", { tabIds: [1], groupId: 5 }], ["ungroup", [1, 2]]]);
	});
});
