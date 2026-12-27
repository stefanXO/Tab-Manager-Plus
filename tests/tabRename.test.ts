"use strict";

// Unit tests for tabs that get a new id (src/popup/tabRename.ts, SearchPicks)

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { renameIn, NewIds } from "../src/popup/tabRename.ts";
import { SearchPicks } from "../src/popup/searchPicks.ts";

describe("a tab gets a new id", () => {
	test("it stays in the selection, at its place; another tab changes nothing", () => {
		const selection = new Set([3, 1, 2]);
		renameIn(selection, 1, 9);
		assert.deepEqual([...selection], [3, 9, 2]);
		renameIn(selection, 7, 8);
		assert.deepEqual([...selection], [3, 9, 2]);
	});

	test("a window list from before the news gets the new id, also after two changes", () => {
		const ids = new NewIds();
		const tabs = [{ id: 1 }, { id: 2 }, {}];
		ids.apply(tabs);
		assert.deepEqual(tabs, [{ id: 1 }, { id: 2 }, {}]);
		ids.add(1, 11);
		ids.add(11, 12);
		ids.apply(tabs);
		assert.deepEqual(tabs, [{ id: 12 }, { id: 2 }, {}]);
	});

	test("a tab the search selected still leaves with the search", () => {
		const selection = new Set<number>([5]);
		const picks = new SearchPicks();
		picks.pick(selection, 1);
		renameIn(selection, 1, 9);
		picks.rename(1, 9);
		picks.unpickAll(selection);
		assert.deepEqual([...selection], [5]);
	});
});
