"use strict";

// src/helpers/widthClasses.ts: the narrow layouts' classes on <html>. They
// follow the page's width like the max-width queries they replace, and stay
// put through Chrome's 25px sizing pass of an action popup (a query switched
// there and back on every frame, and each switch restyled the whole popup).
// Run with: npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import { widthClasses, trackWidthClasses, WIDTH_STEPS, MIN_REAL_WIDTH } from "../src/helpers/widthClasses.ts";

test("a width gets the class of every step it is within, as max-width queries did", () => {
	assert.deepEqual(widthClasses(800), []);
	assert.deepEqual(widthClasses(541), []);
	assert.deepEqual(widthClasses(540), ["upto-540"]);
	assert.deepEqual(widthClasses(500), ["upto-540"]);
	assert.deepEqual(widthClasses(450), ["upto-450", "upto-540"]);
	assert.deepEqual(widthClasses(313), ["upto-313", "upto-450", "upto-540"]);
	assert.deepEqual(widthClasses(160), ["upto-199", "upto-313", "upto-450", "upto-540"]);
	assert.deepEqual(widthClasses(MIN_REAL_WIDTH), WIDTH_STEPS.map((s) => "upto-" + s));
});

test("Chrome's sizing pass (under 100px) is not a width", () => {
	for (const w of [0, 25, 99.5, NaN]) assert.equal(widthClasses(w), null);
});

function fakePage(width : number) {
	const classes = new Set<string>();
	let toggles = 0;
	const root = {
		classList: {
			toggle(name : string, on : boolean) {
				if (on !== classes.has(name)) toggles++;
				if (on) classes.add(name); else classes.delete(name);
			},
		},
	} as unknown as HTMLElement;
	let onResize = () => {};
	const win = { innerWidth: width, addEventListener: (_ : "resize", f : () => void) => { onResize = f; } };
	return { root, win, classes, resize(w : number) { win.innerWidth = w; onResize(); }, toggles: () => toggles };
}

test("a popup inside a step keeps its classes through the 25px pass", () => {
	const page = fakePage(500);
	trackWidthClasses(page.root, page.win);
	assert.deepEqual([...page.classes], ["upto-540"]);
	const before = page.toggles();
	for (let frame = 0; frame < 10; frame++) {
		page.resize(25);
		page.resize(500);
	}
	assert.equal(page.toggles(), before, "no class switched");
	assert.deepEqual([...page.classes], ["upto-540"]);
});

test("a real resize moves the classes, both ways", () => {
	const page = fakePage(800);
	trackWidthClasses(page.root, page.win);
	assert.equal(page.classes.size, 0);
	page.resize(300);
	assert.deepEqual([...page.classes].sort(), ["upto-313", "upto-450", "upto-540"]);
	page.resize(700);
	assert.equal(page.classes.size, 0);
});

test("a page that starts in the sizing pass gets its classes at the first real width", () => {
	const page = fakePage(25);
	trackWidthClasses(page.root, page.win);
	assert.equal(page.classes.size, 0);
	page.resize(450);
	assert.deepEqual([...page.classes].sort(), ["upto-450", "upto-540"]);
});

test("a second call on the same page adds no second listener", () => {
	const page = fakePage(500);
	let listeners = 0;
	const win = { get innerWidth() { return page.win.innerWidth; }, addEventListener: () => { listeners++; } };
	trackWidthClasses(page.root, win);
	trackWidthClasses(page.root, win);
	assert.equal(listeners, 1);
});
