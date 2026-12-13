"use strict";

// The port the icon's popup holds open so that the worker empties the icon's
// hover title while the popup shows (src/helpers/popupPort.ts, #258).
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { holdPopupPort } from "../src/helpers/popupPort.ts";

function fakePort() {
	const listeners : (() => void)[] = [];
	return { onDisconnect: { addListener: (l : () => void) => { listeners.push(l); } }, close: () => listeners.forEach((l) => l()) };
}

describe("holdPopupPort", () => {
	test("connects once and stays on that port", () => {
		const ports : ReturnType<typeof fakePort>[] = [];
		holdPopupPort(() => { const p = fakePort(); ports.push(p); return p; }, (again) => again());
		assert.equal(ports.length, 1);
	});

	test("connects again each time the worker closes the port", () => {
		const ports : ReturnType<typeof fakePort>[] = [];
		const waits : (() => void)[] = [];
		holdPopupPort(() => { const p = fakePort(); ports.push(p); return p; }, (again) => { waits.push(again); });
		ports[0].close();
		assert.equal(ports.length, 1, "not before the wait is over");
		waits[0]();
		assert.equal(ports.length, 2);
		ports[1].close();
		waits[1]();
		assert.equal(ports.length, 3);
	});

	test("a connect that throws ends it", () => {
		let calls = 0;
		holdPopupPort(() => { calls++; throw new Error("Extension context invalidated."); }, (again) => again());
		assert.equal(calls, 1);
	});
});
