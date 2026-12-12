import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { buildSavedWindow } from "../src/helpers/sessions.ts";
import { groupColor, groupLabel, groupOf, GROUP_COLORS, NO_GROUP, nextColor, savedGroupsOf, groupsToRestore, afterDrop, type TabGroupInfo } from "../src/helpers/tabGroups.ts";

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

