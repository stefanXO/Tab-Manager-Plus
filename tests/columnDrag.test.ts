"use strict";

// Unit tests for the list view's column handle math in src/popup/columnDrag.ts
// (TAB349 prototype). Run with: npm test

import {test} from "node:test";
import assert from "node:assert/strict";
import {countFor, widthAt, cssWidth, gridColumns, edgesFor, MIN_COLUMN} from "../src/popup/columnDrag.ts";

const popup = {avail: 768, gap: 8};    // the 800px popup: 8px padding each side, 16px scrollbar
const wide = {avail: 1568, gap: 8};

test("countFor matches auto-fill + minmax(w, 1fr)", () => {
	assert.equal(countFor(popup, 480), 1);
	assert.equal(countFor(popup, 380), 2);
	assert.equal(countFor(popup, 300), 2);
	assert.equal(countFor(wide, 480), 3);
	assert.equal(countFor(wide, 300), 5);
	// never zero, even past the container
	assert.equal(countFor(popup, 2000), 1);
});

test("widthAt: the right edge means one column at any width", () => {
	assert.equal(widthAt(popup, 767), "one");
	assert.equal(widthAt(popup, 760), "one");
	assert.equal(widthAt(popup, 500), 500);
	assert.equal(widthAt(popup, 40), MIN_COLUMN);
});

test("cssWidth / gridColumns", () => {
	assert.equal(cssWidth("one"), "100%");
	assert.equal(cssWidth(320), "320px");
	assert.equal(gridColumns(320), "repeat(auto-fill, minmax(min(320px, 100%), 1fr))");
	assert.equal(gridColumns("one"), "repeat(auto-fill, minmax(min(100%, 100%), 1fr))");
});

test("edgesFor: equal tracks, the last edge is the content's right edge", () => {
	assert.deepEqual(edgesFor(popup, 1), [768]);
	assert.deepEqual(edgesFor(popup, 2), [380, 768]);
});
