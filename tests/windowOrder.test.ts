import { test } from "node:test";
import assert from "node:assert/strict";
import { boundsSignature, orderWindows, pickWindowOrder, readWindowOrder, stepWindowOrder, WINDOW_ORDERS, WINDOW_ORDER_LABELS, WINDOW_ORDER_DIRECTIONS } from "../src/helpers/windowOrder.ts";
import type { WindowSort } from "../src/helpers/windowOrder.ts";

const win = (id : number, more : object = {}) => ({ id, state: "normal", left: 0, top: 0, tabs: [] as unknown[], ...more });
const tabs = (n : number) => ({ tabs: Array.from({ length: n }, () => ({})) });
const ids = (windows : { id : number }[]) => windows.map((w) => w.id);
const by = (more : Partial<WindowSort>) : WindowSort => ({ order: "age", reverse: false, minimizedLast: true, windowAge: [], ...more });

test("last active: the worker's order, a window it does not know yet first", () => {
	const windows = [win(1), win(2), win(3), win(9)];
	assert.deepEqual(ids(orderWindows(windows, by({ windowAge: [3, 1, 2] }))), [9, 3, 1, 2]);
	assert.deepEqual(ids(orderWindows(windows, by({ windowAge: [3, 1, 2], reverse: true }))), [2, 1, 3, 9]);
});

test("order opened: by window id, whatever was focused last", () => {
	const windows = [win(30), win(10), win(20)];
	assert.deepEqual(ids(orderWindows(windows, by({ order: "opened", windowAge: [20, 30, 10] }))), [10, 20, 30]);
	assert.deepEqual(ids(orderWindows(windows, by({ order: "opened", windowAge: [10, 30, 20] }))), [10, 20, 30]);
	assert.deepEqual(ids(orderWindows(windows, by({ order: "opened", reverse: true }))), [30, 20, 10]);
});

test("only last active moves a window when the focus changes", () => {
	const windows = [win(3, { left: 500, ...tabs(2) }), win(1, { left: 0, ...tabs(7) }), win(2, { left: 900, ...tabs(4) })];
	const names = new Map([[1, "Work"], [2, "Life"]]);
	const colors = new Map([[3, "color4"], [1, "color2"]]);
	for (const order of WINDOW_ORDERS) {
		const before = ids(orderWindows(windows, by({ order, names, colors, windowAge: [1, 2, 3] })));
		const after = ids(orderWindows(windows, by({ order, names, colors, windowAge: [3, 2, 1] })));
		if (order === "age") assert.notDeepEqual(before, after);
		else assert.deepEqual(before, after, order);
	}
});

test("name: A to Z without regard to case, numbers by value, unnamed windows last in both directions", () => {
	const windows = [win(1), win(2), win(3), win(4), win(5)];
	const names = new Map([[2, "work"], [3, "Admin"], [4, "Tab 10"], [5, "Tab 9"]]);
	assert.deepEqual(ids(orderWindows(windows, by({ order: "name", names }))), [3, 5, 4, 2, 1]);
	assert.deepEqual(ids(orderWindows(windows, by({ order: "name", names, reverse: true }))), [2, 4, 5, 3, 1]);
	// a name of spaces is no name; no names at all: the order of opening
	assert.deepEqual(ids(orderWindows([win(2), win(1)], by({ order: "name", names: new Map([[2, "  "]]) }))), [1, 2]);
	assert.deepEqual(ids(orderWindows([win(2), win(1)], by({ order: "name" }))), [1, 2]);
});

test("colour: by palette slot as a number, windows without a colour last in both directions", () => {
	const windows = [win(1), win(2), win(3), win(4)];
	const colors = new Map([[1, "default"], [2, "color10"], [3, "color2"]]);
	assert.deepEqual(ids(orderWindows(windows, by({ order: "color", colors }))), [3, 2, 1, 4]);
	assert.deepEqual(ids(orderWindows(windows, by({ order: "color", colors, reverse: true }))), [2, 3, 1, 4]);
});

test("tab count: most tabs first, equal counts by order of opening", () => {
	const windows = [win(4, tabs(2)), win(1, tabs(2)), win(2, tabs(9)), win(3, { tabs: undefined })];
	assert.deepEqual(ids(orderWindows(windows, by({ order: "tabs" }))), [2, 1, 4, 3]);
	assert.deepEqual(ids(orderWindows(windows, by({ order: "tabs", reverse: true }))), [3, 1, 4, 2]);
});

test("position on screen: left to right, then top to bottom", () => {
	const windows = [win(1, { left: 800, top: 0 }), win(2, { left: -1200, top: 50 }), win(3, { left: 0, top: 400 }), win(4, { left: 0, top: 10 })];
	assert.deepEqual(ids(orderWindows(windows, by({ order: "position" }))), [2, 4, 3, 1]);
	assert.deepEqual(ids(orderWindows(windows, by({ order: "position", reverse: true }))), [1, 3, 4, 2]);
	// the bounds compare as numbers also where width and height differ (the
	// 5.3.0 prototype's size order multiplied one window's width by the other's height)
	assert.deepEqual(ids(orderWindows([win(2, { left: 10 }), win(1, { left: 10 })], by({ order: "position" }))), [1, 2]);
});

test("minimized windows: last in every order, or in their place when not separated", () => {
	const windows = [win(1, { state: "minimized" }), win(2), win(3, { state: "minimized" }), win(4)];
	for (const order of WINDOW_ORDERS) {
		const sorted = orderWindows(windows, by({ order, windowAge: [1, 2, 3, 4] }));
		assert.deepEqual(sorted.map((w) => w.state), ["normal", "normal", "minimized", "minimized"], order);
	}
	assert.deepEqual(ids(orderWindows(windows, by({ order: "opened" }))), [2, 4, 1, 3]);
	assert.deepEqual(ids(orderWindows(windows, by({ order: "opened", reverse: true }))), [4, 2, 3, 1]);
	assert.deepEqual(ids(orderWindows(windows, by({ order: "opened", minimizedLast: false }))), [1, 2, 3, 4]);
	assert.deepEqual(ids(orderWindows(windows, by({ order: "age", minimizedLast: false, windowAge: [3, 4, 1, 2] }))), [3, 4, 1, 2]);
});

test("the list handed in is left as it was", () => {
	const windows = [win(2), win(1)];
	const sorted = orderWindows(windows, by({ order: "opened" }));
	assert.deepEqual(ids(windows), [2, 1]);
	assert.notEqual(sorted, windows);
});

test("a stored value that is no order reads as last active", () => {
	for (const order of WINDOW_ORDERS) assert.equal(readWindowOrder(order), order);
	for (const bad of [undefined, null, "", "fixed", "size", 3, true]) assert.equal(readWindowOrder(bad), "age");
});

test("picking an order: another one starts as listed, the active one again flips", () => {
	assert.deepEqual(pickWindowOrder({ order: "age", reverse: false }, "tabs"), { order: "tabs", reverse: false });
	assert.deepEqual(pickWindowOrder({ order: "age", reverse: true }, "tabs"), { order: "tabs", reverse: false });
	assert.deepEqual(pickWindowOrder({ order: "tabs", reverse: false }, "tabs"), { order: "tabs", reverse: true });
	assert.deepEqual(pickWindowOrder({ order: "tabs", reverse: true }, "tabs"), { order: "tabs", reverse: false });
});

test("the arrow keys step through the orders and wrap", () => {
	assert.equal(stepWindowOrder("age", 1), "opened");
	assert.equal(stepWindowOrder("age", -1), "position");
	assert.equal(stepWindowOrder("position", 1), "age");
});

test("every order has a label and both directions named, no two alike", () => {
	const labels = WINDOW_ORDERS.map((o) => WINDOW_ORDER_LABELS[o]);
	assert.equal(new Set(labels).size, WINDOW_ORDERS.length);
	for (const order of WINDOW_ORDERS) {
		const [listed, reversed] = WINDOW_ORDER_DIRECTIONS[order];
		assert.ok(listed && reversed && listed !== reversed, order);
	}
});

test("the windows' places as a string: the same until a window moves, opens, closes or is minimized", () => {
	const a = win(1, { left: 0, top: 10 }), b = win(2, { left: 400, top: 10 });
	const base = boundsSignature([a, b]);
	// the order the browser hands the windows over in does not matter, nor does the focus or a window's tabs
	assert.equal(boundsSignature([b, a]), base);
	assert.equal(boundsSignature([{ ...a, focused: true, ...tabs(3) }, b]), base);
	assert.notEqual(boundsSignature([{ ...a, left: 5 }, b]), base);
	assert.notEqual(boundsSignature([a, { ...b, top: 11 }]), base);
	assert.notEqual(boundsSignature([a]), base);
	assert.notEqual(boundsSignature([a, b, win(3)]), base);
	assert.notEqual(boundsSignature([a, { ...b, state: "minimized" }]), base);
	assert.equal(boundsSignature([]), "");
});
