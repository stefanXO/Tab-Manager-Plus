"use strict";

// The windows Tab Manager is putting tabs into (src/service_worker/background/limitHold.ts),
// which the tab limit leaves alone meanwhile.
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { holdWindow, releaseWindow, isHeld } from "../src/service_worker/background/limitHold.ts";

describe("limitHold", () => {
	test("a window is held from hold to release", () => {
		assert.equal(isHeld(1), false);
		holdWindow(1);
		assert.equal(isHeld(1), true);
		assert.equal(isHeld(2), false);
		releaseWindow(1);
		assert.equal(isHeld(1), false);
	});

	test("held twice (two drops into one window at once), it is let go by the second release", () => {
		holdWindow(7);
		holdWindow(7);
		releaseWindow(7);
		assert.equal(isHeld(7), true);
		releaseWindow(7);
		assert.equal(isHeld(7), false);
	});

	test("a release without a hold does nothing", () => {
		releaseWindow(9);
		assert.equal(isHeld(9), false);
		holdWindow(9);
		assert.equal(isHeld(9), true);
		releaseWindow(9);
	});
});
