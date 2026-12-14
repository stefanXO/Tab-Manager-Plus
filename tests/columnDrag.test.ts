"use strict";

// Unit tests for the list view's column handle math in src/popup/columnDrag.ts
// and its two settings in src/helpers/listColumns.ts. Run with: npm test

import {test} from "node:test";
import assert from "node:assert/strict";
import {countFor, widthAt, widthAtEdge, edgeAt, cssWidth, gridColumns} from "../src/popup/columnDrag.ts";
import {MIN_COLUMN, readListColumns, readColumnWidth, columnWidthOf, columnSettings} from "../src/helpers/listColumns.ts";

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
	assert.equal(widthAt(popup, 40), MIN_COLUMN.vertical);
});

test("cssWidth / gridColumns", () => {
	assert.equal(cssWidth("one"), "100%");
	assert.equal(cssWidth(320), "320px");
	assert.equal(gridColumns(320), "repeat(auto-fill, minmax(min(320px, 100%), 1fr))");
	assert.equal(gridColumns("one"), "repeat(auto-fill, minmax(min(100%, 100%), 1fr))");
});

test("the settings: anything unknown reads as Auto at the stylesheet's width", () => {
	assert.equal(readListColumns("one"), "one");
	assert.equal(readListColumns("auto"), "auto");
	assert.equal(readListColumns(undefined), "auto");
	assert.equal(readListColumns(3), "auto");
	assert.equal(readColumnWidth(0), 0);
	assert.equal(readColumnWidth(320.4), 320);
	assert.equal(readColumnWidth(100), MIN_COLUMN.vertical);
	assert.equal(readColumnWidth(100, 160), 160);
	assert.equal(readColumnWidth(-5), 0);
	assert.equal(readColumnWidth("320"), 0);
	assert.equal(readColumnWidth(NaN), 0);
});

test("columnWidthOf: One column wins over a stored width, List only", () => {
	assert.equal(columnWidthOf("vertical", "auto", 0), null);
	assert.equal(columnWidthOf("vertical", "auto", 320), 320);
	assert.equal(columnWidthOf("vertical", "one", 320), "one");
	assert.equal(columnWidthOf("vertical", "one", 0), "one");
	// the block layouts: their own width and minimum, never one column
	assert.equal(columnWidthOf("blocks", "one", 0), null);
	assert.equal(columnWidthOf("blocks", "one", 200), 200);
	assert.equal(columnWidthOf("blocks", "auto", 100), MIN_COLUMN.blocks);
	assert.equal(columnWidthOf("blocks-big", "auto", 100), MIN_COLUMN["blocks-big"]);
});

test("widthAt in a block layout: no one-column zone, held at the whole width", () => {
	assert.equal(widthAt(popup, 767, 160, false), 767);
	assert.equal(widthAt(popup, 900, 160, false), 768);
	assert.equal(widthAt(popup, 100, 160, false), 160);
});

test("columnSettings: what a drag and a double click store", () => {
	assert.deepEqual(columnSettings(320, 0), {listColumns: "auto", listColumnWidth: 320});
	// the right edge: one column, the width from before stays for Auto
	assert.deepEqual(columnSettings("one", 320), {listColumns: "one", listColumnWidth: 320});
	// a drag out of One column
	assert.deepEqual(columnSettings(400, 320), {listColumns: "auto", listColumnWidth: 400});
	// a double click
	assert.deepEqual(columnSettings(null, 320), {listColumns: "auto", listColumnWidth: 0});
});

test("widthAtEdge: any column's edge, k columns and k-1 gaps left of the pointer", () => {
	// the first edge is widthAt
	assert.equal(widthAtEdge(wide, 300, 1), 300);
	assert.equal(widthAtEdge(wide, 1567, 1), "one");
	// the second edge at 608: two 300 columns and one gap
	assert.equal(widthAtEdge(wide, 608, 2), 300);
	assert.equal(edgeAt(wide, 300, 2), 608);
	assert.equal(widthAtEdge(wide, 3 * 400 + 2 * 8, 3), 400);
	// no one-column zone past the first edge, the minimum still holds
	assert.equal(widthAtEdge(wide, 1567, 2), 780);
	assert.equal(widthAtEdge(wide, 100, 3), 240);
	assert.equal(widthAtEdge(wide, 100, 3, 160, false), 160);
});
