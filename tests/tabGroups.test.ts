"use strict";

// Tab groups helper: pure plans, colours, and calls that do nothing when the
// browser has no tab groups API. Run with: npm test

import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
	groupRuns, foldedAway, dropRegroup, savedGroups, restorePlan, nextColor, groupLabel, groupsAvailable,
	loadGroups, regroupMoved, groupsOptional, groupCss, groupNew, groupInto, ungroupAll, updateGroup, groupsEnabled, groupsOnNow, labelCells, labelLines, groupVars,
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
	test("with a shown filter, a run whose tabs are all hidden gives no header", () => {
		const groups = new Map([[5, g(5)], [7, g(7)]]);
		const tabs = [{ id: 1, groupId: 5 }, { id: 2, groupId: 5 }, { id: 3, groupId: 7 }, { id: 4, groupId: 7 }];
		const shown = new Set([4]);
		assert.deepEqual(groupRuns(tabs, groups, (tab) => shown.has(tab.id)), [{ group: g(7), start: 2, end: 4 }]);
	});
	test("one shown tab keeps the whole run, hidden tabs counted in", () => {
		const groups = new Map([[5, g(5)]]);
		const tabs = [{ id: 1, groupId: 5 }, { id: 2, groupId: 5 }, { id: 3, groupId: 5 }];
		assert.deepEqual(groupRuns(tabs, groups, (tab) => tab.id === 3), [{ group: g(5), start: 0, end: 3 }]);
	});
});

describe("labelCells", () => {
	test("1 cell when the name fits one, else 2", () => {
		assert.equal(labelCells("X"), 1);
		assert.equal(labelCells("Reddit"), 2);
		assert.equal(labelCells("Tab Manager work"), 2);
	});
	test("an unnamed group takes 1 cell (it shows a dot)", () => {
		assert.equal(labelCells(""), 1);
		assert.equal(labelCells("   "), 1);
	});
	test("the edge: 2 columns fit 1 cell", () => {
		assert.equal(labelCells("AB"), 1);
		assert.equal(labelCells("ABC"), 2);
		assert.equal(labelCells("Weekend trip planning"), 2);
	});
	test("spaces around the name do not count", () => {
		assert.equal(labelCells("  X  "), 1);
	});
	test("a wide character (CJK, emoji) counts as two columns", () => {
		assert.equal(labelCells("仕"), 1);
		assert.equal(labelCells("仕事"), 2);
		assert.equal(labelCells("🎵"), 1);
		assert.equal(labelCells("🎵 Music"), 2);
	});
});

describe("labelLines", () => {
	test("a name that fits one line keeps one line, in both sizes", () => {
		for (const big of [false, true]) {
			assert.equal(labelLines("X", big), 1);
			assert.equal(labelLines("Reddit", big), 1);
			assert.equal(labelLines("", big), 1);
		}
	});
	test("a longer name takes two lines", () => {
		assert.equal(labelLines("Tab Manager work", false), 2);
		assert.equal(labelLines("Tab Manager work", true), 2);
	});
	test("Big Blocks fits one column more on one line", () => {
		assert.equal(labelLines("Youtube", false), 1);
		assert.equal(labelLines("Shopping", false), 2);
		assert.equal(labelLines("Shopping", true), 1);
		assert.equal(labelLines("Groceries", true), 2);
	});
	test("wide characters count double", () => {
		assert.equal(labelLines("仕事です", false), 2);
		assert.equal(labelLines("仕事", false), 1);
	});
});

test("groupVars gives the colour, wash, fill and text of the group's colour", () => {
	assert.deepEqual(groupVars("cyan"), {
		"--group-color": "var(--group-cyan, #007b83)",
		"--group-wash": "var(--group-wash-cyan)",
		"--group-fill": "var(--group-fill-cyan)",
		"--group-text": "var(--group-text-cyan)",
	});
	assert.deepEqual(groupVars("nope" as never), groupVars("grey"));
});

describe("foldedAway", () => {
	// the popup leaves a tab out when the browser has its group collapsed
	const groups = new Map([[5, g(5, { collapsed: true })], [6, g(6)]]);
	const none = new Set<number>();
	test("a tab of a group collapsed in the browser is left out", () => {
		assert.equal(foldedAway({ id: 1, groupId: 5 }, groups, none, false, none), true);
	});
	test("the browser's state decides: an expanded group leaves nothing out", () => {
		assert.equal(foldedAway({ id: 1, groupId: 6 }, groups, none, false, none), false);
	});
	test("a selected tab of a collapsed group stays on screen", () => {
		assert.equal(foldedAway({ id: 1, groupId: 5 }, groups, new Set([1]), false, none), false);
	});
	test("while a search runs, a tab that matches it stays on screen", () => {
		// raw: the tabs the search does not match
		assert.equal(foldedAway({ id: 1, groupId: 5 }, groups, none, true, new Set([2])), false);
		assert.equal(foldedAway({ id: 2, groupId: 5 }, groups, none, true, new Set([2])), true);
	});
	test("without a search, raw does not count", () => {
		assert.equal(foldedAway({ id: 1, groupId: 5 }, groups, none, false, new Set([2])), true);
	});
	test("an unknown group or no group hides nothing", () => {
		assert.equal(foldedAway({ id: 1, groupId: 9 }, groups, none, false, none), false);
		assert.equal(foldedAway({ id: 1, groupId: -1 }, groups, none, false, none), false);
		assert.equal(foldedAway({ id: 1 }, groups, none, false, none), false);
		assert.equal(foldedAway(undefined, groups, none, false, none), false);
	});
});

describe("dropRegroup", () => {
	test("a tab dropped between two tabs of one group joins it", () => {
		const r = dropRegroup([{ id: 1, groupId: 1 }, { id: 2, groupId: -1 }, { id: 3, groupId: 1 }], new Set([2]));
		assert.deepEqual([...r.join], [[1, [2]]]);
		assert.deepEqual(r.leave, []);
	});
	test("a tab dropped at the edge of its own group keeps its group", () => {
		const r = dropRegroup([{ id: 1, groupId: 1 }, { id: 2, groupId: 1 }, { id: 3 }], new Set([2]));
		assert.equal(r.join.size, 0);
		assert.deepEqual(r.leave, []);
		const first = dropRegroup([{ id: 2, groupId: 1 }, { id: 1, groupId: 1 }, { id: 3 }], new Set([2]));
		assert.equal(first.join.size, 0);
		assert.deepEqual(first.leave, []);
	});
	test("a group of one tab that was moved stays a group", () => {
		const r = dropRegroup([{ id: 1 }, { id: 2, groupId: 4 }, { id: 3, groupId: 5 }], new Set([2]));
		assert.equal(r.join.size, 0);
		assert.deepEqual(r.leave, []);
	});
	test("a whole group dragged as a block keeps its group", () => {
		const r = dropRegroup([{ id: 9 }, { id: 1, groupId: 1 }, { id: 2, groupId: 1 }, { id: 3, groupId: 1 }, { id: 8 }], new Set([1, 2, 3]));
		assert.equal(r.join.size, 0);
		assert.deepEqual(r.leave, []);
	});
	test("a tab of another group dropped between two tabs of a group joins it", () => {
		const r = dropRegroup([{ id: 1, groupId: 1 }, { id: 2, groupId: 2 }, { id: 3, groupId: 1 }, { id: 4, groupId: 2 }], new Set([2]));
		assert.deepEqual([...r.join], [[1, [2]]]);
		assert.deepEqual(r.leave, []);
	});
	test("tabs dropped together between two tabs of a group all join it", () => {
		const r = dropRegroup([{ id: 1, groupId: 1 }, { id: 2 }, { id: 3, groupId: 4 }, { id: 5, groupId: 1 }], new Set([2, 3]));
		assert.deepEqual([...r.join], [[1, [2, 3]]]);
		assert.deepEqual(r.leave, []);
	});
	test("a block of another group dropped between two tabs of a group keeps its own", () => {
		const r = dropRegroup([{ id: 1, groupId: 1 }, { id: 2, groupId: 2 }, { id: 3, groupId: 2 }, { id: 4, groupId: 1 }], new Set([2, 3]));
		assert.equal(r.join.size, 0);
		assert.deepEqual(r.leave, []);
	});
	test("a tab dropped far from the rest of its group leaves while the group has other tabs", () => {
		const r = dropRegroup([{ id: 1, groupId: 1 }, { id: 3 }, { id: 2, groupId: 1 }], new Set([2]));
		assert.equal(r.join.size, 0);
		assert.deepEqual(r.leave, [2]);
	});
	test("a grouped tab dropped before another group leaves", () => {
		const r = dropRegroup([{ id: 2, groupId: 2 }, { id: 1, groupId: 1 }, { id: 3, groupId: 2 }], new Set([2]));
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

describe("savedGroups order", () => {
	test("keeps each group once, in the order the tabs first use it", () => {
		const groups = new Map([[1, g(1)], [2, g(2)], [3, g(3)]]);
		assert.deepEqual(savedGroups([{ groupId: 2 }, { groupId: 2 }, { groupId: -1 }, { groupId: 1 }], groups).map((x) => x.id), [2, 1]);
	});
	test("an empty groups map gives an empty list", () => {
		assert.deepEqual(savedGroups([{ groupId: 2 }], new Map()), []);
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

describe("restorePlan more", () => {
	const sg = (id : number) : SavedTabGroup => ({ id, title: "S" + id, color: "red", collapsed: false });
	test("a saved group no tab uses is skipped, positions come by saved group", () => {
		const plan = restorePlan([{ groupId: 8 }, { groupId: 3 }, {}, { groupId: 8 }], [sg(3), sg(5), sg(8)]);
		assert.deepEqual(plan.map((p) => [p.group.id, p.positions]), [[3, [1]], [8, [0, 3]]]);
	});
});

test("dropRegroup: one move can join, keep and leave", () => {
	const order = [{ id: 1, groupId: 1 }, { id: 3 }, { id: 2, groupId: 1 }, { id: 4 }, { id: 6, groupId: 1 }];
	const r = dropRegroup(order, new Set([3, 4, 6]));
	assert.deepEqual([...r.join], [[1, [3]]]);
	assert.deepEqual(r.leave, [6]);
});

test("groupLabel keeps a non-Latin name, groupCss covers all nine colours", () => {
	assert.equal(groupLabel({ title: "SideStore 安装与 JIT" }), "SideStore 安装与 JIT");
	for (const c of ["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"] as const) {
		const css = groupCss(c);
		assert.ok(css.startsWith("var(--group-" + c + ", #") && /#[0-9a-f]{6}\)$/.test(css), css);
	}
});

test("nextColor of an unknown colour starts the cycle at grey", () => {
	assert.equal(nextColor("nope" as never), "grey");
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
				query: async () => [{ id: 3, groupId: 1, index: 2 }, { id: 1, groupId: 1, index: 0 }, { id: 2, groupId: -1, index: 1 }, { id: 4, groupId: 2, index: 3 }, { id: 5, groupId: 2, index: 4 }, { id: 7, groupId: -1, index: 5 }, { id: 6, groupId: 2, index: 6 }],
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
		assert.deepEqual(log, [["update", 5, { title: "y" }], ["group", { tabIds: [1], groupId: 5 }]]);
	});
	const ungroupStub = (query : (o : unknown) => Promise<{ id : number }[]>, log : number[][]) => {
		globals.chrome = { tabGroups: {}, tabs: { query, ungroup: async (ids : number[]) => { log.push(ids); } } };
	};
	test("ungroupAll ungroups the tabs the browser says are in the group", async () => {
		const log : number[][] = [];
		ungroupStub(async () => [{ id: 7 }, { id: 8 }], log);
		await ungroupAll(5, [1, 2]);
		assert.deepEqual(log, [[7, 8]]);
	});
	test("ungroupAll falls back to the known tabs when the query fails", async () => {
		const log : number[][] = [];
		ungroupStub(async () => { throw new Error("no"); }, log);
		await ungroupAll(5, [1, 2]);
		assert.deepEqual(log, [[1, 2]]);
	});
	test("ungroupAll uses the browser's tabs when none are known", async () => {
		const log : number[][] = [];
		ungroupStub(async () => [{ id: 9 }], log);
		await ungroupAll(5, []);
		assert.deepEqual(log, [[9]]);
	});
	test("regroupMoved resolves when the browser fails", async (t) => {
		t.mock.method(console, "error", () => {});
		globals.chrome = {
			tabGroups: {},
			tabs: {
				query: async () => [{ id: 1, groupId: 1, index: 0 }, { id: 2, groupId: -1, index: 1 }, { id: 3, groupId: 1, index: 2 }],
				group: async () => { throw new Error("no"); },
			},
		};
		await regroupMoved(1, new Set([2]));
	});
});

test("groupsOptional reads the manifest", () => {
	assert.equal(groupsOptional(), false);
	globals.chrome = { runtime: { getManifest: () => ({ optional_permissions: ["tabGroups"] }) } };
	assert.equal(groupsOptional(), true);
	globals.chrome = { runtime: { getManifest: () => ({ optional_permissions: ["sessions"] }) } };
	assert.equal(groupsOptional(), false);
	globals.chrome = { runtime: { getManifest: () => ({}) } };
	assert.equal(groupsOptional(), false);
});

test("groupCss gives a colour, and grey for an unknown one", () => {
	assert.equal(groupCss("red"), "var(--group-red, #d93025)");
	assert.equal(groupCss("nope" as never), groupCss("grey"));
	assert.equal(groupCss("toString" as never), groupCss("grey"));
});

describe("groupsEnabled", () => {
	test("needs the API, and the permission when it is optional", () => {
		assert.equal(groupsEnabled(false, false, true), false);
		assert.equal(groupsEnabled(true, false, false), true);
		assert.equal(groupsEnabled(true, true, false), false);
		assert.equal(groupsEnabled(true, true, true), true);
	});
	test("groupsOnNow asks the browser for the permission only when it is optional", async () => {
		assert.equal(await groupsOnNow(), false);
		let asked = 0;
		const make = (optional : string[], granted : boolean) => ({
			tabGroups: {},
			runtime: { getManifest: () => ({ optional_permissions: optional }) },
			permissions: { contains: async () => { asked++; return granted; } },
		});
		globals.chrome = make([], false);
		assert.equal(await groupsOnNow(), true);
		assert.equal(asked, 0);
		globals.chrome = make(["tabGroups"], false);
		assert.equal(await groupsOnNow(), false);
		globals.chrome = make(["tabGroups"], true);
		assert.equal(await groupsOnNow(), true);
	});
});
