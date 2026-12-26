"use strict";

// Tab groups helper: pure plans, colours, and calls that do nothing when the
// browser has no tab groups API. Run with: npm test

import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
	groupRuns, foldedAway, dropRegroup, savedGroups, restorePlan, nextColor, groupLabel, groupsAvailable,
	loadGroups, regroupMoved, groupsOptional, groupCss, groupNew, groupInto, ungroupAll, updateGroup, groupsEnabled, groupsOnNow, groupsAllowed, labelCells, labelLines, groupVars, groupMovePlan, moveGroup, newTabInGroup, groupTabIds, deleteGroupHelp,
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

describe("groupMovePlan", () => {
	// a window's tabs: a letter per tab, "g" + id for a group's tab, "p" pinned
	const win = (spec : string) => spec.split(" ").map((x, i) => ({ id: i + 1, groupId: x.startsWith("g") ? Number(x.slice(1)) : -1, pinned: x === "p" }));
	// what the moves give: the window's spec after them (the group's tabs as "G")
	const after = (spec : string, groupId : number, plan : number[] | null) : string => {
		let tabs = spec.split(" ");
		const mine = (t : string) => t === "g" + groupId;
		for (const index of plan ?? []) {
			const run = tabs.filter(mine);
			const rest = tabs.filter((t) => !mine(t));
			const at = index === -1 ? rest.length : index;
			tabs = [...rest.slice(0, at), ...run, ...rest.slice(at)];
		}
		return tabs.join(" ");
	};
	test("another window: one move, the gap as the index, the end as -1", () => {
		const w = win("a b c");
		assert.deepEqual(groupMovePlan(w, 9, 0), [0]);
		assert.deepEqual(groupMovePlan(w, 9, 2), [2]);
		assert.deepEqual(groupMovePlan(w, 9, undefined), [-1]);
		assert.deepEqual(groupMovePlan(w, 9, 3), [-1]);
	});
	test("its own window, forward: to the end first, then back to the place", () => {
		// a [g5 g5] b c: before c
		assert.deepEqual(groupMovePlan(win("a g5 g5 b c"), 5, 4), [-1, 2]);
		assert.equal(after("a g5 g5 b c", 5, groupMovePlan(win("a g5 g5 b c"), 5, 4)), "a b g5 g5 c");
		// to the end: one move
		assert.deepEqual(groupMovePlan(win("a g5 g5 b c"), 5, undefined), [-1]);
	});
	test("its own window, backward: one move, the gap as it is", () => {
		assert.deepEqual(groupMovePlan(win("a b g5 g5"), 5, 0), [0]);
		assert.deepEqual(groupMovePlan(win("a b g5 g5"), 5, 1), [1]);
	});
	test("[Work] a [Two Two] b: before b, and back to right after a", () => {
		const spec = "g5 a g7 g7 b";
		const plan = groupMovePlan(win(spec), 5, 4);
		assert.deepEqual(plan, [-1, 3]);
		assert.equal(after(spec, 5, plan), "a g7 g7 g5 b");
		// then from there to right after a: before Two's first tab (its edge, not inside)
		const spec2 = "a g7 g7 g5 b";
		const plan2 = groupMovePlan(win(spec2), 5, 1);
		assert.deepEqual(plan2, [1]);
		assert.equal(after(spec2, 5, plan2), "a g5 g7 g7 b");
	});
	test("inside itself, right before or right after it: nothing", () => {
		const w = win("a g5 g5 b");
		for (const gap of [1, 2, 3]) assert.equal(groupMovePlan(w, 5, gap), null, String(gap));
		assert.equal(groupMovePlan(win("a g5 g5"), 5, undefined), null);
	});
	test("between two tabs of another group: before it in its first half, after it otherwise", () => {
		const w = win("a g7 g7 g7 g7 b");
		assert.deepEqual(groupMovePlan(w, 9, 2), [1]);
		assert.deepEqual(groupMovePlan(w, 9, 3), [5]);
		assert.deepEqual(groupMovePlan(w, 9, 4), [5]);
		// the middle of a two-tab group: after it
		assert.deepEqual(groupMovePlan(win("g7 g7"), 9, 1), [-1]);
		// at its edges it is not inside
		assert.deepEqual(groupMovePlan(w, 9, 1), [1]);
		assert.deepEqual(groupMovePlan(w, 9, 5), [5]);
	});
	test("into another group in its own window", () => {
		// second half of g7: after it, the end
		assert.deepEqual(groupMovePlan(win("g5 a g7 g7 g7 g7"), 5, 5), [-1]);
		// first half of g7: before g7, after a
		const spec = "g5 a g7 g7 g7 g7";
		assert.equal(after(spec, 5, groupMovePlan(win(spec), 5, 3)), "a g5 g7 g7 g7 g7");
		// a three-tab group, from its own window's start: the first half puts it before
		const three = "a b g7 g7 g7 g5";
		assert.equal(after(three, 5, groupMovePlan(win(three), 5, 3)), "a b g5 g7 g7 g7");
		// its second half: after g7, which is where it already is
		assert.equal(groupMovePlan(win(three), 5, 4), null);
		// g7 right after it: before g7 is where it is
		assert.equal(groupMovePlan(win("g5 g7 g7 g7"), 5, 2), null);
	});
	test("never before or between the pinned tabs", () => {
		const w = win("p p a b");
		assert.deepEqual(groupMovePlan(w, 9, 0), [2]);
		assert.deepEqual(groupMovePlan(w, 9, 1), [2]);
		assert.equal(groupMovePlan(win("p p g5 a"), 5, 0), null);
		assert.deepEqual(groupMovePlan(win("p p a g5"), 5, 1), [2]);
	});
	test("an empty window: the end", () => {
		assert.deepEqual(groupMovePlan([], 5, 0), [-1]);
	});
});

describe("moving a group, a new tab in a group", () => {
	test("do nothing without the API", async () => {
		await moveGroup(5, 1, -1);
		assert.equal(await newTabInGroup(5), undefined);
	});
	test("moveGroup asks tabGroups.move", async () => {
		const calls : unknown[] = [];
		(globalThis as any).chrome = { tabGroups: { move: async (...a : unknown[]) => { calls.push(a); } } };
		await moveGroup(5, 2, 3);
		assert.deepEqual(calls, [[5, { windowId: 2, index: 3 }]]);
	});
	const browserWith = (collapsed : boolean, calls : unknown[], groupFails = false) => ({
		tabGroups: {
			get: async (id : number) => ({ id, windowId: 8, title: "T", color: "red", collapsed }),
			update: async (id : number, p : unknown) => { calls.push(["update", id, p]); },
		},
		tabs: {
			query: async (q : unknown) => { calls.push(["query", q]); return [{ index: 4, windowId: 8 }, { index: 2, windowId: 8 }, { index: 3, windowId: 8 }]; },
			create: async (p : unknown) => { calls.push(["create", p]); return { id: 77 }; },
			group: async (p : unknown) => { calls.push(["group", p]); if (groupFails) throw new Error("no"); return 5; },
			remove: async (id : number) => { calls.push(["remove", id]); },
		},
	});
	test("newTabInGroup opens after the group's last tab, in the window of its tabs, and puts it in the group", async () => {
		const calls : unknown[] = [];
		(globalThis as any).chrome = browserWith(false, calls);
		assert.equal(await newTabInGroup(5), 77);
		assert.deepEqual(calls, [["query", { groupId: 5 }], ["create", { windowId: 8, index: 5 }], ["group", { tabIds: [77], groupId: 5 }]]);
	});
	test("a collapsed group is expanded first", async () => {
		const calls : unknown[] = [];
		(globalThis as any).chrome = browserWith(true, calls);
		assert.equal(await newTabInGroup(5), 77);
		assert.deepEqual(calls.map((c) => (c as unknown[])[0]), ["query", "update", "create", "group"]);
		assert.deepEqual(calls[1], ["update", 5, { collapsed: false }]);
	});
	test("a tab that cannot join the group is closed again", async () => {
		const calls : unknown[] = [];
		(globalThis as any).chrome = browserWith(false, calls, true);
		await assert.rejects(newTabInGroup(5));
		assert.deepEqual(calls.at(-1), ["remove", 77]);
	});
});

describe("joining a group: Firefox is told the group's window, Chrome is not", () => {
	for (const firefox of [false, true]) test(firefox ? "Firefox" : "Chrome", async () => {
		const calls : unknown[] = [];
		(globalThis as any).chrome = {
			tabGroups: { get: async () => ({ id: 5, collapsed: false }) },
			tabs: {
				group: async (p : unknown) => { calls.push(p); },
				create: async () => ({ id: 77 }),
				// 1 and 3 in group 5, 2 moved between them
				query: async () => [{ id: 1, index: 0, groupId: 5, windowId: 8 }, { id: 2, index: 1, groupId: -1, windowId: 8 }, { id: 3, index: 2, groupId: 5, windowId: 8 }],
			},
		};
		(globalThis as any).IS_FIREFOX = firefox;
		try {
			await groupInto([1], 5, 8);
			await newTabInGroup(5);
			await regroupMoved(8, new Set([2]));
		} finally {
			delete (globalThis as any).IS_FIREFOX;
		}
		const where = firefox ? { createProperties: { windowId: 8 } } : {};
		assert.deepEqual(calls, [{ tabIds: [1], groupId: 5, ...where }, { tabIds: [77], groupId: 5, ...where }, { tabIds: [2], groupId: 5, ...where }]);
	});
	test("groupInto and groupNew need tabs.group only", async () => {
		const calls : unknown[] = [];
		(globalThis as any).chrome = { tabs: { group: async (p : unknown) => { calls.push(p); return 6; } } };
		await groupInto([1], 5, 8);
		assert.equal(await groupNew([1], 8), 6);
		assert.deepEqual(calls, [{ tabIds: [1], groupId: 5 }, { tabIds: [1], createProperties: { windowId: 8 } }]);
		(globalThis as any).chrome = { tabs: {} };
		await groupInto([1], 5, 8);
		assert.equal(await groupNew([1], 8), undefined);
	});
});

test("groupsAllowed: the permission, also while the API is not there yet", async () => {
	const chromeWith = (granted : boolean) => ({ runtime: { getManifest: () => ({ optional_permissions: ["tabGroups"] }) }, permissions: { contains: async () => granted } });
	(globalThis as any).chrome = chromeWith(true);
	assert.equal(await groupsAllowed(), true);
	assert.equal(await groupsOnNow(), false);
	(globalThis as any).chrome = chromeWith(false);
	assert.equal(await groupsAllowed(), false);
	// Firefox: a plain permission, the API says it
	(globalThis as any).chrome = { tabGroups: {}, runtime: { getManifest: () => ({ optional_permissions: ["sessions"] }) } };
	assert.equal(await groupsAllowed(), true);
	(globalThis as any).chrome = { runtime: { getManifest: () => ({}) } };
	assert.equal(await groupsAllowed(), false);
});

test("groupTabIds: the browser's tabs of the group, the known ones when it does not say", async () => {
	const queries : unknown[] = [];
	(globalThis as any).chrome = { tabs: { query: async (q : unknown) => { queries.push(q); return [{ id: 1 }, {}, { id: 3 }]; } } };
	assert.deepEqual(await groupTabIds(5, [1, 2]), [1, 3]);
	assert.deepEqual(queries, [{ groupId: 5 }]);
	(globalThis as any).chrome = { tabs: { query: async () => { throw new Error("no groupId"); } } };
	assert.deepEqual(await groupTabIds(5, [1, 2]), [1, 2]);
});

test("deleteGroupHelp says how many tabs close", () => {
	assert.equal(deleteGroupHelp(3, false), "Closes the 3 tabs of this group. Undo brings them back.");
	assert.equal(deleteGroupHelp(1, false), "Closes the 1 tab of this group. Undo brings it back.");
	assert.equal(deleteGroupHelp(3, true), "Closes the 3 tabs of this group and its window, which has no other tabs. Undo brings them back.");
});
