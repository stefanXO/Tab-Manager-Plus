"use strict";

// Firefox shows a window's name in front of the window title. The browser
// does not keep that with the window, so after a restart the worker sets it
// again on every window that got its name back (tracking.ts cleanUp).
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { titlePreface, prefacesAfterMatch, reconcile, livePrints, windowFingerprint } from "../src/helpers/windows.ts";
import type { WindowStore, StoredPrint } from "../src/helpers/windows.ts";

const win = (id : number, urls : string[]) => ({ id, incognito: false, tabs: urls.map((url) => ({ url })) }) as any;

describe("titlePreface", () => {
	test("a name goes in front of the title with a dash", () => {
		assert.equal(titlePreface("Work"), "Work - ");
	});
	test("no name clears the preface", () => {
		assert.equal(titlePreface(""), "");
		assert.equal(titlePreface(undefined), "");
	});
});

describe("prefacesAfterMatch", () => {
	test("every refreshed window with a name gets its preface", () => {
		const names = new Map([[11, "Work"], [12, "Mail"], [99, "Other"]]);
		assert.deepEqual(prefacesAfterMatch([11, 12], names), [[11, "Work - "], [12, "Mail - "]]);
	});
	test("a window that only got a color back is left alone", () => {
		// refreshed, but no name stored for it: nothing to put in its title
		assert.deepEqual(prefacesAfterMatch([11], new Map()), []);
		assert.deepEqual(prefacesAfterMatch([11, 12], new Map([[12, "Mail"]])), [[12, "Mail - "]]);
	});
	test("nothing refreshed, nothing to set", () => {
		assert.deepEqual(prefacesAfterMatch([], new Map([[12, "Mail"]])), []);
	});

	test("after a restart: the windows reconcile hands the names to are the ones that get the preface", async () => {
		// last session: window 5 "Work", window 6 only a color; ids forgotten at the start (negative)
		const work = win(21, ["https://a.example/", "https://b.example/"]);
		const colored = win(22, ["https://c.example/"]);
		const plain = win(23, ["https://d.example/"]);
		const store : WindowStore = {
			names: new Map([[-5, "Work"]]),
			colors: new Map([[-6, "red"]]),
			hashes: new Map<number, StoredPrint>([[-5, await windowFingerprint(work)], [-6, await windowFingerprint(colored)]]),
			orphaned: new Map(),
		};
		const live = await Promise.all([work, colored, plain].map(livePrints));
		const result = reconcile(store, live, 1000, false, 60000);
		assert.deepEqual(result.refresh.slice().sort(), [21, 22]);
		assert.deepEqual(prefacesAfterMatch(result.refresh, store.names), [[21, "Work - "]]);
	});
});
