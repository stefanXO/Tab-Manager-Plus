"use strict";

// Unit tests for clampPopupSize and frameWidth in src/helpers/popup_size.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clampPopupSize, frameWidth } from "../src/helpers/popup_size.ts";

test("the stored size stays in the options' range", () => {
	assert.deepEqual(clampPopupSize(8, 600), { width: 450, height: 600 });
	assert.deepEqual(clampPopupSize(1000, 900), { width: 800, height: 600 });
	assert.deepEqual(clampPopupSize(600, 100), { width: 600, height: 400 });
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
