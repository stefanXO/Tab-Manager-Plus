import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { groupColor, groupLabel, groupOf, GROUP_COLORS, NO_GROUP, type TabGroupInfo } from "../src/helpers/tabGroups.ts";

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
});
