import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sortMenuKey, menuRowAfter } from "../src/popup/sortMenuKeys.ts";

const ORDERS = 6;
const key = (k : string, more : object = {}) => sortMenuKey({ key: k, ...more }, ORDERS);

test("1 to 6 pick an order; a digit past the last order does nothing and still stops at the menu", () => {
	assert.deepEqual(key("1"), { action: { kind: "pick", index: 0 }, stop: true, prevent: true });
	assert.deepEqual(key("6"), { action: { kind: "pick", index: 5 }, stop: true, prevent: true });
	for (const k of ["7", "9", "0"]) assert.deepEqual(key(k), { action: { kind: "none" }, stop: true, prevent: false });
});

test("M switches the minimized section, in either case", () => {
	assert.deepEqual(key("m").action, { kind: "minimized" });
	assert.deepEqual(key("M").action, { kind: "minimized" });
});

test("arrows, Home and End move the focus and never reach the tab cards' keyboard handling", () => {
	const moves : [string, string][] = [["ArrowDown", "next"], ["ArrowUp", "previous"], ["Home", "first"], ["End", "last"]];
	for (const [k, to] of moves) assert.deepEqual(key(k), { action: { kind: "move", to }, stop: true, prevent: true });
});

test("Enter and Space act as a click; Escape closes and is cancelled, so the popup stays open", () => {
	assert.deepEqual(key("Enter").action, { kind: "activate" });
	assert.deepEqual(key(" ").action, { kind: "activate" });
	assert.deepEqual(key("Escape"), { action: { kind: "close" }, stop: true, prevent: true });
});

test("a held key acts once", () => {
	for (const k of ["3", "m", "Enter", " "]) assert.deepEqual(key(k, { repeat: true }), { action: { kind: "none" }, stop: true, prevent: true });
	// the focus keeps moving while an arrow is held
	assert.deepEqual(key("ArrowDown", { repeat: true }).action, { kind: "move", to: "next" });
});

test("with Ctrl, Cmd or Alt held nothing happens in the menu, nothing reaches the manager, the browser keeps its shortcut", () => {
	// Ctrl/Cmd+Delete with tabs selected closed those tabs (TabManager.checkKey) while the menu was open
	for (const k of ["Delete", "Backspace", "1", "m", "ArrowDown", "Enter", "a", "r"]) {
		for (const mod of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { ctrlKey: true, altKey: true }]) {
			assert.deepEqual(key(k, mod), { action: { kind: "none" }, stop: true, prevent: false }, k + " " + JSON.stringify(mod));
		}
	}
});

test("Tab is the one key let through: the focus leaves and the menu closes", () => {
	assert.deepEqual(key("Tab"), { action: { kind: "leave" }, stop: false, prevent: false });
	// with a modifier it is the browser's (Ctrl+Tab switches tabs) and stops at the menu
	assert.deepEqual(key("Tab", { ctrlKey: true }), { action: { kind: "none" }, stop: true, prevent: false });
});

test("letters and Delete are not a search and not a shortcut while the menu is open", () => {
	for (const k of ["a", "Z", "Delete", "Backspace", "F2", "/"]) assert.deepEqual(key(k), { action: { kind: "none" }, stop: true, prevent: false });
});

test("the focus walks the rows and wraps", () => {
	assert.equal(menuRowAfter(0, 7, "next"), 1);
	assert.equal(menuRowAfter(6, 7, "next"), 0);
	assert.equal(menuRowAfter(0, 7, "previous"), 6);
	assert.equal(menuRowAfter(3, 7, "previous"), 2);
	// nothing focused yet (the menu itself has the focus)
	assert.equal(menuRowAfter(-1, 7, "next"), 0);
	assert.equal(menuRowAfter(-1, 7, "previous"), 6);
	assert.equal(menuRowAfter(4, 7, "first"), 0);
	assert.equal(menuRowAfter(4, 7, "last"), 6);
	assert.equal(menuRowAfter(0, 0, "next"), -1);
});

test("the menu takes its keys with a listener of its own, ahead of the list's", () => {
	// statsHover.ts listens for keydown on #root natively: a React handler on the menu runs after it (React
	// listens at its container, above #root), so stopping the key there came too late
	const menu = readFileSync(new URL("../src/popup/views/SortMenu.tsx", import.meta.url), "utf8");
	assert.match(menu, /addEventListener\("keydown"/);
	assert.doesNotMatch(menu, /onKeyDown=/);
});
