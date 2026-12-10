"use strict";

// Firefox with the optional "sessions" permission: a window carries its name
// and color in itself (sessions.setWindowValue), and reconcile gives a window
// that the browser brought back exactly what it carries, before any
// fingerprint matching.
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { reconcile, livePrints, windowFingerprint, prefacesAfterMatch } from "../src/helpers/windows.ts";
import type { WindowStore, StoredPrint, WindowTag } from "../src/helpers/windows.ts";

const win = (id : number, urls : string[]) => ({ id, incognito: false, tabs: urls.map((url) => ({ url })) }) as any;
const DAY = 24 * 60 * 60 * 1000;

async function setup(stored : [number, string | undefined, string | undefined, any][], liveWindows : any[]) {
	const store : WindowStore = { names: new Map(), colors: new Map(), hashes: new Map<number, StoredPrint>(), orphaned: new Map() };
	for (const [id, name, color, window] of stored) {
		if (name) store.names.set(id, name);
		if (color) store.colors.set(id, color);
		store.hashes.set(id, await windowFingerprint(window));
	}
	return { store, live: await Promise.all(liveWindows.map(livePrints)) };
}

describe("reconcile with window tags", () => {
	test("two windows with the same tabs get their own names back, not swapped", async () => {
		const twin = ["https://t.example/1", "https://t.example/2"];
		// last session: -5 "First", -6 "Second"; the restore recreated them in the other order
		const { store, live } = await setup([[-5, "First", "red", win(0, twin)], [-6, "Second", "blue", win(0, twin)]], [win(31, twin), win(32, twin)]);
		const tagged = new Map<number, WindowTag>([[31, { name: "Second", color: "blue" }], [32, { name: "First", color: "red" }]]);
		const result = reconcile(store, live, 1000, false, DAY, new Set(), tagged);
		assert.deepEqual([...store.names].sort(), [[31, "Second"], [32, "First"]]);
		assert.deepEqual([...store.colors].sort(), [[31, "blue"], [32, "red"]]);
		assert.deepEqual(result.refresh.slice().sort(), [31, 32]);
		assert.equal(result.restartOrphans, false);
	});

	test("a window whose tabs changed since the name was stored still gets it", async () => {
		const { store, live } = await setup([[-5, "Work", undefined, win(0, ["https://a.example/"])]], [win(41, ["https://a.example/", "https://new.example/", "https://other.example/"])]);
		const result = reconcile(store, live, 1000, false, DAY, new Set(), new Map([[41, { name: "Work" }]]));
		assert.deepEqual([...store.names], [[41, "Work"]]);
		assert.deepEqual(result.refresh, [41]);
		// the entry it came from is used up: nothing left waiting or aging
		assert.deepEqual([...store.orphaned], []);
		assert.equal(store.hashes.has(-5), false);
		assert.equal(store.hashes.get(41), live[0].print);
	});

	test("the used-up entry cannot go to a second window with the same tabs", async () => {
		const tabs = ["https://a.example/"];
		const { store, live } = await setup([[-5, "Work", undefined, win(0, tabs)]], [win(51, tabs), win(52, tabs)]);
		// only 52 carries the name; 51 has the same tabs and the lower id, the fingerprint match alone would pick it
		reconcile(store, live, 1000, false, DAY, new Set(), new Map([[52, { name: "Work" }]]));
		assert.deepEqual([...store.names], [[52, "Work"]]);
	});

	test("with two stored entries of the same name, the one whose tabs match is used up", async () => {
		const { store, live } = await setup([[-5, "Work", undefined, win(0, ["https://old.example/"])], [-6, "Work", undefined, win(0, ["https://b.example/"])]], [win(61, ["https://b.example/"])]);
		reconcile(store, live, 1000, false, DAY, new Set(), new Map([[61, { name: "Work" }]]));
		assert.deepEqual([...store.names].sort((a, b) => a[0] - b[0]), [[-5, "Work"], [61, "Work"]]);
	});

	test("two stored entries share a name: the one with the tag's color is used up, whatever its tabs or id", async () => {
		// the red "Work" is the older entry and its tabs match nothing; the blue one is what this window was
		const { store, live } = await setup([[-5, "Work", "red", win(0, ["https://r.example/"])], [-6, "Work", "blue", win(0, ["https://b.example/"])]], [win(65, ["https://moved.example/"])]);
		reconcile(store, live, 1000, false, DAY, new Set(), new Map([[65, { name: "Work", color: "blue" }]]));
		assert.deepEqual([...store.names].sort((a, b) => a[0] - b[0]), [[-5, "Work"], [65, "Work"]]);
		assert.deepEqual([...store.colors].sort((a, b) => a[0] - b[0]), [[-5, "red"], [65, "blue"]]);
	});

	test("a tag with nothing stored for it is taken as it is", async () => {
		const { store, live } = await setup([], [win(71, ["https://a.example/"])]);
		const result = reconcile(store, live, 1000, false, DAY, new Set(), new Map([[71, { name: "Kept", color: "green" }]]));
		assert.deepEqual([...store.names], [[71, "Kept"]]);
		assert.deepEqual([...store.colors], [[71, "green"]]);
		assert.deepEqual(result.refresh, [71]);
	});

	test("a color-only tag uses up a color-only entry, not a named one of that color", async () => {
		const { store, live } = await setup([[-5, "Named", "red", win(0, ["https://n.example/"])], [-6, undefined, "red", win(0, ["https://c.example/"])]], [win(81, ["https://moved.example/"])]);
		reconcile(store, live, 1000, false, DAY, new Set(), new Map([[81, { color: "red" }]]));
		assert.deepEqual([...store.colors].sort((a, b) => a[0] - b[0]), [[-5, "red"], [81, "red"]]);
		assert.deepEqual([...store.names], [[-5, "Named"]]);
	});

	test("a window the store already knows keeps what the store says", async () => {
		const { store, live } = await setup([[91, "Renamed", undefined, win(0, ["https://a.example/"])]], [win(91, ["https://a.example/"])]);
		const result = reconcile(store, live, 1000, false, DAY, new Set(), new Map([[91, { name: "Stale" }]]));
		assert.deepEqual([...store.names], [[91, "Renamed"]]);
		assert.deepEqual(result.refresh, []);
	});

	test("an empty tag changes nothing, and untagged windows still match by fingerprint", async () => {
		const tabs = ["https://a.example/", "https://b.example/"];
		const { store, live } = await setup([[-5, "Work", undefined, win(0, tabs)]], [win(101, tabs)]);
		const result = reconcile(store, live, 1000, false, DAY, new Set(), new Map([[101, {}]]));
		assert.deepEqual([...store.names], [[101, "Work"]]);
		assert.deepEqual(result.refresh, [101]);
	});

	test("the Firefox title preface goes to the windows that got a name from their tag", async () => {
		const { store, live } = await setup([], [win(111, ["https://a.example/"]), win(112, ["https://b.example/"])]);
		const result = reconcile(store, live, 1000, false, DAY, new Set(), new Map<number, WindowTag>([[111, { name: "Work" }], [112, { color: "red" }]]));
		assert.deepEqual(prefacesAfterMatch(result.refresh, store.names), [[111, "Work - "]]);
	});
});
