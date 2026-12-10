"use strict";

// Unit tests for src/popup/cardClick.ts: which clicks on a window card (not on
// a tab, the name or an icon) focus the window or restore the saved window,
// and close the popup with it (#152).
// Run with: npm test  (== node --test tests/)

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { cardClickActs, cardClickEventActs, TILE_MARGIN, type CardClick } from "../src/popup/cardClick.ts";

// two rows of two 32px tiles, 8px apart (Blocks), in a card from 0,0 to 300,200
const tiles = [
	{ left: 16, top: 40, right: 48, bottom: 72 },
	{ left: 56, top: 40, right: 88, bottom: 72 },
	{ left: 16, top: 80, right: 48, bottom: 112 },
	{ left: 56, top: 80, right: 88, bottom: 112 },
];
const click = (over : Partial<CardClick>) : CardClick => ({ x: 250, y: 150, modifier: false, selected: 0, onActions: false, tiles, ...over });

describe("cardClickActs: a plain click on free card space", () => {
	test("far from every tile, nothing selected: the card acts", () => {
		assert.equal(cardClickActs(click({})), true);
	});
	test("a card with no tile on screen acts", () => {
		assert.equal(cardClickActs(click({ x: 20, y: 50, tiles: [] })), true);
	});
	test("the title line, more than the margin above the tiles", () => {
		assert.equal(cardClickActs(click({ x: 150, y: 40 - TILE_MARGIN - 1 })), true);
	});
});

describe("cardClickActs: while selecting the card does nothing", () => {
	test("a tab is selected", () => {
		assert.equal(cardClickActs(click({ selected: 1 })), false);
		assert.equal(cardClickActs(click({ selected: 20 })), false);
	});
	test("a modifier key is held", () => {
		assert.equal(cardClickActs(click({ modifier: true })), false);
	});
});

describe("cardClickActs: next to a tile the card does nothing", () => {
	test("the gap between two tiles side by side", () => {
		assert.equal(cardClickActs(click({ x: 52, y: 56 })), false);
	});
	test("the gap between two tiles above each other", () => {
		assert.equal(cardClickActs(click({ x: 32, y: 76 })), false);
	});
	test("where four tiles meet", () => {
		assert.equal(cardClickActs(click({ x: 52, y: 76 })), false);
	});
	test("the padding left of a tile and above the first row", () => {
		assert.equal(cardClickActs(click({ x: 8, y: 56 })), false);
		assert.equal(cardClickActs(click({ x: 32, y: 34 })), false);
	});
	test("the margin itself counts, one pixel more does not", () => {
		assert.equal(cardClickActs(click({ x: 88 + TILE_MARGIN, y: 56 })), false);
		assert.equal(cardClickActs(click({ x: 88 + TILE_MARGIN + 1, y: 56 })), true);
		assert.equal(cardClickActs(click({ x: 70, y: 112 + TILE_MARGIN })), false);
		assert.equal(cardClickActs(click({ x: 70, y: 112 + TILE_MARGIN + 1 })), true);
	});
	test("past a corner both distances must be within the margin", () => {
		assert.equal(cardClickActs(click({ x: 88 + TILE_MARGIN, y: 112 + TILE_MARGIN })), false);
		assert.equal(cardClickActs(click({ x: 88 + TILE_MARGIN + 1, y: 112 })), true);
	});
	test("List rows that touch: the side padding of a row", () => {
		const rows = [{ left: 8, top: 30, right: 292, bottom: 58 }, { left: 8, top: 58, right: 292, bottom: 86 }];
		assert.equal(cardClickActs(click({ x: 4, y: 58, tiles: rows })), false);
		assert.equal(cardClickActs(click({ x: 296, y: 40, tiles: rows })), false);
		assert.equal(cardClickActs(click({ x: 150, y: 86 + TILE_MARGIN + 1, tiles: rows })), true);
	});
});

describe("cardClickActs: the row of action icons", () => {
	test("between two icons the card does nothing", () => {
		assert.equal(cardClickActs(click({ onActions: true })), false);
	});
});

describe("cardClickEventActs: read from the click event", () => {
	const tile = (rect, shown = true) => ({ offsetParent: shown ? {} : null, getBoundingClientRect: () => rect });
	const card = (list) => ({ querySelectorAll: (sel : string) => sel === ".tab" ? list : [] });
	const target = (inActions : boolean) => ({ closest: (sel : string) => inActions && sel === ".window-actions" ? {} : null });
	const event = (over = {}) => ({ clientX: 250, clientY: 150, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false,
		target: target(false) as unknown as EventTarget, currentTarget: card(tiles.map((t) => tile(t))) as unknown as EventTarget, ...over });

	test("free space acts, a selection or any modifier stops it", () => {
		assert.equal(cardClickEventActs(event(), 0), true);
		assert.equal(cardClickEventActs(event(), 2), false);
		for (const key of ["shiftKey", "ctrlKey", "metaKey", "altKey"]) assert.equal(cardClickEventActs(event({ [key]: true }), 0), false, key);
	});
	test("the gap between two tiles", () => {
		assert.equal(cardClickEventActs(event({ clientX: 52, clientY: 56 }), 0), false);
	});
	test("a tile the search hides takes no space", () => {
		const hidden = card(tiles.map((t) => tile(t, false))) as unknown as EventTarget;
		assert.equal(cardClickEventActs(event({ clientX: 52, clientY: 56, currentTarget: hidden }), 0), true);
	});
	test("inside the row of action icons", () => {
		assert.equal(cardClickEventActs(event({ target: target(true) as unknown as EventTarget }), 0), false);
	});
});
