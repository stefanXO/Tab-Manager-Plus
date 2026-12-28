"use strict";

// Unit tests for clampPopupSize, frameWidth, capToRoom, roomFrom and sizeChanged in src/helpers/popup_size.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clampPopupSize, frameWidth, capToRoom, roomFrom, pageMinHeight, hidesTopBar, sizeChanged, POPUP_MIN_HEIGHT, POPUP_MAX_HEIGHT } from "../src/helpers/popup_size.ts";
import { SETTING_RULES } from "../src/popup/settingsFile.ts";

test("the stored size stays in the options' range", () => {
	assert.deepEqual(clampPopupSize(8, 600), { width: 450, height: 600 });
	assert.deepEqual(clampPopupSize(1000, 900), { width: 800, height: 600 });
	assert.deepEqual(clampPopupSize(600, 100), { width: 600, height: 200 });
});

// #254: the popup can be as short as 200 px
test("a popup height down to 200 is kept, below that it is 200", () => {
	assert.deepEqual(clampPopupSize(800, 200), { width: 800, height: 200 });
	assert.deepEqual(clampPopupSize(800, 250), { width: 800, height: 250 });
	assert.deepEqual(clampPopupSize(800, 399), { width: 800, height: 399 });
	assert.deepEqual(clampPopupSize(800, 199), { width: 800, height: 200 });
	assert.deepEqual(clampPopupSize(800, 0), { width: 800, height: 200 });
});

test("the options, the settings file and the popup share one height range", () => {
	assert.equal(POPUP_MIN_HEIGHT, 200);
	assert.equal(POPUP_MAX_HEIGHT, 600);
	assert.equal(SETTING_RULES.tabHeight.min, POPUP_MIN_HEIGHT);
	assert.equal(SETTING_RULES.tabHeight.max, POPUP_MAX_HEIGHT);
	// the options' number field (TabOptions.tsx)
	const options = readFileSync(new URL("../src/popup/views/TabOptions.tsx", import.meta.url), "utf8");
	assert.match(options, /id="enable_tabHeight"[\s\S]*?min="200" max="600"/);
	// height on the left, width on the right: changing the width resizes the
	// popup, whose right edge stays under the toolbar icon, so the width field
	// on the right stays under the mouse
	assert.ok(options.indexOf('id="enable_tabHeight"') < options.indexOf('id="enable_tabWidth"'));
});

// a short popup leaves the header out: it took a quarter of a 200 px popup
test("the header goes below 300 px of popup height", () => {
	assert.equal(hidesTopBar(200), true);
	assert.equal(hidesTopBar(299), true);
	assert.equal(hidesTopBar(300), false);
	assert.equal(hidesTopBar(600), false);
	// not known yet: keep it
	assert.equal(hidesTopBar(0), false);
	assert.equal(hidesTopBar(NaN), false);
});

// the page's min-height: what Chrome sizes the action popup by
test("the page is as tall as the popup is set to, also below 400", () => {
	assert.equal(pageMinHeight(600, false), 600);
	assert.equal(pageMinHeight(450, false), 451);
	assert.equal(pageMinHeight(200, false), 201);
	assert.equal(pageMinHeight(250, false), 251);
	// not known yet: the old 400
	assert.equal(pageMinHeight(0, false), 400);
	// Firefox capped to the screen: exactly the room
	assert.equal(pageMinHeight(240, true), 240);
});

// Chrome shows an action popup at most 800x600 px of the screen: at 150%
// browser zoom that is a viewport of 533x400 CSS px, and less again when the
// screen has no room (high display scaling). The frame takes the viewport's
// width then, so the header's buttons and the right side stay in view (#297).
test("the frame is as wide as the popup Chrome really shows", () => {
	assert.equal(frameWidth(800, 533), 533);
	assert.equal(frameWidth(800, 400), 400);
	assert.equal(frameWidth(450, 320), 320);
	// a fraction of a pixel is cut, never added: the frame must not overflow
	assert.equal(frameWidth(800, 457.14), 457);
});

test("the frame keeps the requested width when the popup has room", () => {
	assert.equal(frameWidth(800, 800), 800);
	// the popup with a vertical scrollbar next to the page, or a wider own tab
	assert.equal(frameWidth(450, 459), 450);
	assert.equal(frameWidth(600, 1400), 600);
});

test("a viewport one pixel short is rounding, not a smaller popup", () => {
	// 450 px at 187.5% display scaling is 843.75 device px: Chrome shows 843,
	// a viewport of 449.6 that reads 449. Following it would lay the popup
	// out again on every open for a pixel
	assert.equal(frameWidth(450, 449), 450);
	assert.equal(frameWidth(800, 799.2), 800);
	assert.equal(frameWidth(450, 448), 448);
});

test("the frame ignores Chrome's sizing pass and a page that is not laid out", () => {
	// Chrome lays the popup out 25 px wide (16 at 150% zoom) before every frame
	assert.equal(frameWidth(800, 25), 800);
	assert.equal(frameWidth(800, 16), 800);
	assert.equal(frameWidth(800, 0), 800);
	assert.equal(frameWidth(800, NaN), 800);
	assert.equal(frameWidth(800, 99), 800);
	assert.equal(frameWidth(800, 100), 100);
});

// Firefox keeps the panel at the page's size and cuts it at the screen's edge.
test("the Firefox popup is capped to the room on the screen", () => {
	assert.deepEqual(capToRoom(800, 600, { width: 1200, height: 435 }), { width: 800, height: 435, capped: true });
	assert.deepEqual(capToRoom(800, 600, { width: 537, height: 700 }), { width: 537, height: 600, capped: false });
	assert.deepEqual(capToRoom(800, 600, { width: 1200, height: 900 }), { width: 800, height: 600, capped: false });
});

test("a small screen at high display scaling still caps the Firefox popup", () => {
	// 1366x768 at 250%: 546x307 CSS px, about 240 under the toolbar. The cap
	// used to start at 300px of room, so the page stayed 600 high in a panel
	// 247 high and the bottom bar was cut off (#297)
	assert.deepEqual(capToRoom(800, 600, { width: 537, height: 239 }), { width: 537, height: 239, capped: true });
	assert.deepEqual(capToRoom(450, 400, { width: 537, height: 239 }), { width: 450, height: 239, capped: true });
});

test("a panel that is not placed yet does not shrink the Firefox popup", () => {
	assert.deepEqual(capToRoom(800, 600, { width: 0, height: 0 }), { width: 800, height: 600, capped: false });
	assert.deepEqual(capToRoom(800, 600, { width: 40, height: 60 }), { width: 800, height: 600, capped: false });
	// the width is not capped under 300px of room (it depends on the panel's own width)
	assert.deepEqual(capToRoom(800, 600, { width: 223, height: 179 }), { width: 800, height: 179, capped: true });
});

test("the room for the Firefox popup runs from its corner to the screen's edge", () => {
	// a 1920x1040 screen, the panel under the toolbar near the right edge
	assert.deepEqual(roomFrom({ left: 0, top: 0, width: 1920, height: 1040 }, 1100, 90), { width: 812, height: 942 });
	// a second monitor to the right
	assert.deepEqual(roomFrom({ left: 1920, top: 0, width: 1280, height: 720 }, 2300, 90), { width: 892, height: 622 });
});

test("sideways the room is never more than Firefox gives a panel", () => {
	// 1366x768 at 250%: 546x307 CSS px. Firefox shows the panel 520 wide at
	// most, 510 of it for the page; the page was 537 wide and cut at the right
	assert.deepEqual(roomFrom({ left: 0, top: 0, width: 546.4, height: 307.2 }, 1.4, 69), { width: 506, height: 230 });
});

// Firefox's toolbar popup fires `resize` after every change of the page: the
// group options menu closed on the one its own opening caused
test("a resize event at the size the page already has is no new size", () => {
	assert.equal(sizeChanged({ width: 800, height: 600 }, { width: 800, height: 600 }), false);
	assert.equal(sizeChanged({ width: 800, height: 600 }, { width: 799, height: 600 }), true);
	assert.equal(sizeChanged({ width: 800, height: 600 }, { width: 800, height: 420 }), true);
});

test("Chrome's 25px sizing pass is no new size", () => {
	assert.equal(sizeChanged({ width: 800, height: 600 }, { width: 25, height: 600 }), false);
	assert.equal(sizeChanged({ width: 800, height: 600 }, { width: NaN, height: 600 }), false);
});
