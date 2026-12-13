import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { buildSavedWindow } from "../src/helpers/sessions.ts";
import { groupColor, groupLabel, groupOf, GROUP_COLORS, NO_GROUP, nextColor, savedGroupsOf, groupsToRestore, afterDrop, groupRequest, groupTabs, regroupDropped, ungroupGroup, groupsSupported, loadTabGroups, groupEvents, type TabGroupInfo } from "../src/helpers/tabGroups.ts";
import { moveSavedTabs } from "../src/popup/savedMove.ts";

const g = (id : number, title = "", color = "blue") : TabGroupInfo => ({ id, title, color, collapsed: false });

describe("tab groups", () => {
	test("a named color maps to its hex, an unknown one to grey", () => {
		assert.equal(groupColor("red"), GROUP_COLORS.red);
		assert.equal(groupColor("nope"), GROUP_COLORS.grey);
		assert.equal(groupColor(undefined), GROUP_COLORS.grey);
	});
	test("an unnamed group has a label", () => {
		assert.equal(groupLabel(g(1, "Work")), "Work");
		assert.equal(groupLabel(g(1, "")), "Unnamed group");
	});
	test("groupOf finds the tab's group", () => {
		const groups = new Map([[5, g(5, "A")]]);
		assert.equal(groupOf({ groupId: 5 }, groups)?.title, "A");
		assert.equal(groupOf({ groupId: NO_GROUP }, groups), undefined);
		assert.equal(groupOf({ groupId: 9 }, groups), undefined);
		assert.equal(groupOf({}, groups), undefined);
		assert.equal(groupOf({ groupId: 5 }, undefined), undefined);
	});
	test("the color dot steps through every color and comes round", () => {
		assert.equal(nextColor("grey"), "blue");
		assert.equal(nextColor("orange"), "grey");
		assert.equal(nextColor("odd"), "grey");
	});
	test("a saved window keeps only the groups its tabs are in, once each", () => {
		const groups = new Map([[1, g(1, "A")], [2, g(2, "B")], [3, g(3, "C")]]);
		const saved = savedGroupsOf([{ groupId: 2 }, { groupId: 2 }, { groupId: NO_GROUP }, { groupId: 1 }], groups);
		assert.deepEqual(saved.map((x) => x.id), [2, 1]);
		assert.deepEqual(savedGroupsOf([{ groupId: NO_GROUP }], groups), []);
		assert.deepEqual(savedGroupsOf([{ groupId: 1 }], undefined), []);
	});
	test("restoring regroups the saved tabs by their saved group", () => {
		const tabs = [{ groupId: 7 }, { groupId: -1 }, { groupId: 7 }, { groupId: 9 }];
		const plan = groupsToRestore(tabs, [g(7, "A"), g(9, "B"), g(11, "gone")]);
		assert.deepEqual(plan.map((p) => [p.group.id, p.positions]), [[7, [0, 2]], [9, [3]]]);
		assert.deepEqual(groupsToRestore(tabs, undefined), []);
	});
	test("a tab dropped between two tabs of a group joins it; anywhere else it leaves its group", () => {
		const t = (id : number, groupId = NO_GROUP) => ({ id, groupId });
		// 1,2 in group 5; 3 dropped between them, 4 dropped at the end, 6 (in group 5) dropped outside
		const order = [t(1, 5), t(3), t(2, 5), t(4), t(6, 5)];
		const r = afterDrop(order, new Set([3, 4, 6]));
		assert.deepEqual([...r.join], [[5, [3]]]);
		assert.deepEqual(r.leave, [6]);
	});
});

describe("a saved window and tab groups", () => {
	const tab = (groupId : number, url = "https://a.test/") => ({ url, title: "t", groupId, index: 0 });
	const base = { id: "x", now: 1, windowsInfo: {}, name: "", incognito: false, firefox: false };
	test("remembers the groups its tabs are in", () => {
		const groups = new Map([[4, { id: 4, title: "Work", color: "red", collapsed: true }]]);
		const saved = buildSavedWindow({ ...base, tabs: [tab(4), tab(-1)], groups });
		assert.deepEqual(saved.tabGroups, [{ id: 4, title: "Work", color: "red", collapsed: true }]);
	});
	test("has no groups key without groups, so older saved windows look the same", () => {
		const saved = buildSavedWindow({ ...base, tabs: [tab(-1)], groups: new Map() });
		assert.equal("tabGroups" in saved, false);
	});
});

describe("making a tab group", () => {
	test("a new group names the window of its tabs, so the browser does not move them to the focused one", () => {
		assert.deepEqual(groupRequest([1, 2], undefined, 7), { tabIds: [1, 2], createProperties: { windowId: 7 } });
	});
	test("tabs that join a group name only the group", () => {
		assert.deepEqual(groupRequest([1, 2], 5, 7), { tabIds: [1, 2], groupId: 5 });
		assert.deepEqual(groupRequest([1], 5, undefined), { tabIds: [1], groupId: 5 });
	});
	test("without a window the request is the bare one", () => {
		assert.deepEqual(groupRequest([1], undefined, undefined), { tabIds: [1] });
	});
});

// the browser's side, as far as src/helpers/tabGroups.ts asks it
function fakeBrowser(tabs : { id : number, index : number, windowId : number, groupId : number }[], withGroups = true) {
	const calls : unknown[] = [];
	const chrome : Record<string, unknown> = {
		tabs: {
			async query(info : { windowId? : number, groupId? : number }) { return tabs.filter((t) => info.groupId !== undefined ? t.groupId === info.groupId : t.windowId === info.windowId); },
			async group(info : unknown) { calls.push(["group", info]); return 99; },
			async ungroup(ids : number[]) { calls.push(["ungroup", ids]); },
		},
	};
	if (withGroups) chrome.tabGroups = { async query() { return []; }, async update() {} };
	return { chrome, calls };
}
async function withBrowser<T>(chrome : unknown, run : () => Promise<T>) : Promise<T> {
	const g = globalThis as { chrome? : unknown };
	const before = g.chrome;
	g.chrome = chrome;
	try { return await run(); } finally { g.chrome = before; }
}

describe("tabs dropped or opened in a window", () => {
	const t = (id : number, index : number, groupId = NO_GROUP, windowId = 1) => ({ id, index, windowId, groupId });
	test("one that landed between two tabs of a group joins it, one that left its group comes out", async () => {
		// window 1: 10 and 11 in group 5 with 20 between them, then 12 (was in group 5) after a loose tab
		const { chrome, calls } = fakeBrowser([t(10, 0, 5), t(20, 1), t(11, 2, 5), t(30, 3), t(12, 4, 5), t(40, 0, 5, 2)]);
		await withBrowser(chrome, () => regroupDropped(1, new Set([20, 12])));
		assert.deepEqual(calls, [["ungroup", [12]], ["group", { tabIds: [20], groupId: 5 }]]);
	});
	test("nothing is asked when the dropped tabs are where they belong", async () => {
		const { chrome, calls } = fakeBrowser([t(10, 0, 5), t(11, 1, 5), t(20, 2)]);
		await withBrowser(chrome, () => regroupDropped(1, new Set([20])));
		assert.deepEqual(calls, []);
	});
	test("without the tab groups (not allowed, or no such browser feature) nothing is touched", async () => {
		const { chrome, calls } = fakeBrowser([t(10, 0, 5), t(20, 1), t(11, 2, 5)], false);
		await withBrowser(chrome, async () => {
			assert.equal(groupsSupported(), false);
			await regroupDropped(1, new Set([20]));
			assert.deepEqual([...(await loadTabGroups())], []);
			assert.deepEqual(groupEvents(), []);
		});
		assert.deepEqual(calls, []);
	});
	test("Ungroup takes out the tabs the browser has in the group now, not only the ones the list knew", async () => {
		const { chrome, calls } = fakeBrowser([t(10, 0, 5), t(11, 1, 5), t(12, 2, 5), t(20, 3)]);
		await withBrowser(chrome, () => ungroupGroup(5, [10, 11]));
		assert.deepEqual(calls, [["ungroup", [10, 11, 12]]]);
	});
	test("a new group is asked for in the tabs' own window", async () => {
		const { chrome, calls } = fakeBrowser([]);
		const id = await withBrowser(chrome, () => groupTabs([1, 2], undefined, 3));
		assert.equal(id, 99);
		assert.deepEqual(calls, [["group", { tabIds: [1, 2], createProperties: { windowId: 3 } }]]);
	});
});

describe("a saved tab and its tab group", () => {
	const tab = (index : number, url : string, groupId? : number) => groupId === undefined ? { index, url } : { index, url, groupId };
	const stored = () => ({
		s1: { id: "s1", name: "S1", order: 0, windowsInfo: {}, tabs: [tab(0, "a", 4), tab(1, "b", 4), tab(2, "c")], tabGroups: [{ id: 4, title: "Work", color: "red", collapsed: false }] },
		s2: { id: "s2", name: "S2", order: 1, windowsInfo: {}, tabs: [tab(0, "e", 4), tab(1, "f")], tabGroups: [{ id: 4, title: "Other", color: "blue", collapsed: false }] },
	});
	test("moved to another saved window it leaves its group behind, even when that window has a group with the same id", () => {
		const r = moveSavedTabs(stored(), [{ sessionId: "s1", index: 0 }], { sessionId: "s2", index: 1, before: true })!;
		assert.deepEqual(r.stored.s2.tabs, [{ index: 0, url: "e", groupId: 4 }, { index: 1, url: "a" }, { index: 2, url: "f" }]);
		// the restore plan of the target: only its own tab is in its group
		assert.deepEqual(groupsToRestore(r.stored.s2.tabs, r.stored.s2.tabGroups).map((p) => p.positions), [[0]]);
		// the tab that stayed keeps its group
		assert.deepEqual(r.stored.s1.tabs, [{ index: 0, url: "b", groupId: 4 }, { index: 1, url: "c" }]);
	});
	test("moved inside its saved window it keeps its group", () => {
		const r = moveSavedTabs(stored(), [{ sessionId: "s1", index: 0 }], { sessionId: "s1", index: 2, before: false })!;
		assert.deepEqual(r.stored.s1.tabs.map((x) => [x.url, (x as { groupId? : number }).groupId]), [["b", 4], ["c", undefined], ["a", 4]]);
	});
});
