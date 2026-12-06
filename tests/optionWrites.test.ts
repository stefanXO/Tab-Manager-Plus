"use strict";

// Unit tests for OptionWrites in src/popup/optionWrites.ts: an option shows its
// new value at once and saves it; a refused save shows the last saved value
// again, even when several saves of the same option overlap.
// Run with: npm test  (== node --test tests/)

import { test } from "node:test";
import assert from "node:assert/strict";
import { OptionWrites, followedSettings, ECHO_MS } from "../src/popup/optionWrites.ts";

// a save that waits until the test settles it
function pendingSave() {
	let settle! : (ok : boolean) => void;
	const done = new Promise<void>((resolve, reject) => {
		settle = (ok) => ok ? resolve() : reject(new Error("QUOTA_BYTES quota exceeded"));
	});
	return { save: () => done, settle };
}

function option(start : number) {
	const writes = new OptionWrites<string, number>();
	const ui = { shown: start };
	const write = (value : number, save : () => Promise<void>) =>
		writes.write("tabWidth", value, ui.shown, (v) => { ui.shown = v; }, save);
	return { ui, write };
}

test("a saved value stays", async () => {
	const { ui, write } = option(800);
	assert.equal(await write(650, async () => {}), true);
	assert.equal(ui.shown, 650);
});

test("a refused save shows the old value again and rejects with the error", async () => {
	const { ui, write } = option(800);
	const s = pendingSave();
	const w = write(650, s.save);
	assert.equal(ui.shown, 650);
	s.settle(false);
	await assert.rejects(w, /quota/);
	assert.equal(ui.shown, 800);
});

test("two overlapping refused saves go back to the value in storage, not the first unsaved one", async () => {
	const { ui, write } = option(800);
	const a = pendingSave(), b = pendingSave();
	const wa = write(650, a.save);
	const wb = write(600, b.save);
	a.settle(false);
	// overtaken: no rollback and no error to report, the newer save decides
	assert.equal(await wa, false);
	assert.equal(ui.shown, 600);
	b.settle(false);
	await assert.rejects(wb);
	assert.equal(ui.shown, 800);
});

test("the older save went through, the newer one is refused: back to the older value once its event says so", async () => {
	// storage events carry storage order: the rollback value follows them
	const writes = new OptionWrites<string, unknown>();
	const ui = { tabWidth: 800 as unknown };
	const write = (value : number, save : () => Promise<void>) => writes.write("tabWidth", value, ui.tabWidth, (v) => { ui.tabWidth = v; }, save);
	const a = pendingSave(), b = pendingSave();
	const wa = write(650, a.save);
	const wb = write(600, b.save);
	writes.skipEvent("tabWidth", 650); // Chrome: the event before the save resolves
	a.settle(true);
	assert.equal(await wa, true);
	b.settle(false);
	await assert.rejects(wb);
	assert.equal(ui.tabWidth, 650);
});

test("after the saves settle, the next refused save starts from the then shown value", async () => {
	const { ui, write } = option(800);
	await write(650, async () => {});
	await assert.rejects(write(600, async () => { throw new Error("no"); }));
	assert.equal(ui.shown, 650);
});

test("options are tracked apart", async () => {
	const writes = new OptionWrites<string, number>();
	const ui : Record<string, number> = { tabWidth: 800, tabHeight: 450 };
	const w = (key : string, value : number, save : () => Promise<void>) =>
		writes.write(key, value, ui[key], (v) => { ui[key] = v; }, save);
	const a = pendingSave();
	const wa = w("tabWidth", 650, a.save);
	await assert.rejects(w("tabHeight", 300, async () => { throw new Error("no"); }));
	assert.deepEqual(ui, { tabWidth: 650, tabHeight: 450 });
	a.settle(false);
	await assert.rejects(wa);
	assert.deepEqual(ui, { tabWidth: 800, tabHeight: 450 });
});

test("an older refused save overtaken by a newer saved one reports nothing and keeps the newer value", async () => {
	const { ui, write } = option(800);
	const a = pendingSave(), b = pendingSave();
	const wa = write(650, a.save);
	const wb = write(600, b.save);
	a.settle(false);
	assert.equal(await wa, false);
	b.settle(true);
	assert.equal(await wb, true);
	assert.equal(ui.shown, 600);
});

test("an object value (the open mode's two switches) goes back as a whole", async () => {
	const writes = new OptionWrites<string, { tab : boolean, window : boolean }>();
	let shown = { tab: false, window: false };
	await assert.rejects(writes.write("openMode", { tab: false, window: true }, shown, (v) => { shown = v; }, async () => { throw new Error("no"); }));
	assert.deepEqual(shown, { tab: false, window: false });
});
test("busy(): a save of the option is on its way", async () => {
	const writes = new OptionWrites<string, number>();
	assert.equal(writes.busy("tabLimit"), false);
	const a = pendingSave(), b = pendingSave();
	const wa = writes.write("tabLimit", 1, 0, () => {}, a.save);
	const wb = writes.write("tabLimit", 12, 1, () => {}, b.save);
	assert.equal(writes.busy("tabLimit"), true);
	assert.equal(writes.busy("tabWidth"), false);
	a.settle(true);
	await wa;
	// the storage event of the first write ("1") must not reach the field typed to 12
	assert.equal(writes.busy("tabLimit"), true);
	b.settle(true);
	await wb;
	assert.equal(writes.busy("tabLimit"), false);
});
// ---- the page's own storage events (views/TabManager.tsx onStorageChanged) ----

function typing() {
	const writes = new OptionWrites<string, unknown>();
	const ui = { tabLimit: 0 as unknown };
	const write = (value : number, save : () => Promise<void>) =>
		writes.write("tabLimit", value, ui.tabLimit, (v) => { ui.tabLimit = v; }, save, { now: 1000 });
	// what onStorageChanged does with an event
	const event = (value : unknown) => {
		if (followedSettings({ tabLimit: { newValue: value } }, ["tabLimit"], writes, 1500).length) ui.tabLimit = value;
	};
	return { writes, ui, write, event };
}

test("Chrome order: the echo of the save of 1 comes while 12 is on its way, and is skipped", async () => {
	const { ui, write, event } = typing();
	const a = pendingSave(), b = pendingSave();
	const wa = write(1, a.save);
	const wb = write(12, b.save);
	event(1);
	a.settle(true);
	await wa;
	assert.equal(ui.tabLimit, 12);
	event(12);
	b.settle(true);
	await wb;
	assert.equal(ui.tabLimit, 12);
});

test("Firefox order: both saves resolve before their events; the older echo is still skipped", async () => {
	const { ui, write, event } = typing();
	const wa = write(1, async () => {});
	const wb = write(12, async () => {});
	await wa; await wb;
	event(1);
	assert.equal(ui.tabLimit, 12);
	event(12);
	assert.equal(ui.tabLimit, 12);
});

test("a value from another page is taken, also while a save is on its way, and a refused save goes back to it", async () => {
	const { ui, write, event } = typing();
	const a = pendingSave();
	const wa = write(5, a.save);
	event(9);
	assert.equal(ui.tabLimit, 9);
	a.settle(false);
	await assert.rejects(wa);
	assert.equal(ui.tabLimit, 9);
});

test("a refused save sends no event: the same value from elsewhere later is taken", async () => {
	const { ui, write, event } = typing();
	await assert.rejects(write(5, async () => { throw new Error("no"); }));
	assert.equal(ui.tabLimit, 0);
	event(5);
	assert.equal(ui.tabLimit, 5);
});

test("an echo that never came (a write that changed nothing) is forgotten after ECHO_MS", async () => {
	const writes = new OptionWrites<string, unknown>();
	await writes.write("tabLimit", 1, 0, () => {}, async () => {}, { now: 1000 });
	await writes.write("tabLimit", 12, 1, () => {}, async () => {}, { now: 1000 });
	// long after, another page writes 1: it is not this page's old echo
	assert.equal(writes.skipEvent("tabLimit", 1, 1000 + ECHO_MS + 1), false);
});

test("a show() that throws leaves no save on its way behind", async () => {
	const writes = new OptionWrites<string, unknown>();
	let calls = 0;
	await assert.rejects(writes.write("theme", "dark", "light", () => { if (calls++ === 0) throw new Error("render"); }, async () => {}));
	assert.equal(writes.busy("theme"), false);
	assert.equal(writes.skipEvent("theme", "dark"), false);
});

test("followedSettings: only setting keys that changed", () => {
	const writes = new OptionWrites<string, unknown>();
	assert.deepEqual(followedSettings({ layout: { newValue: "list" }, windowAge: { newValue: [] } }, ["layout", "theme"], writes), ["layout"]);
});
// ---- second Copilot review on PR #325 ----

test("Firefox order: older save resolved, newer refused before the older event: back to storage, then the event brings the older value", async () => {
	const { ui, write, event } = typing();
	const a = pendingSave(), b = pendingSave();
	const wa = write(650, a.save);
	const wb = write(600, b.save);
	a.settle(true);
	await wa;
	b.settle(false);
	await assert.rejects(wb);
	event(650);
	assert.equal(ui.tabLimit, 650);
});

test("a value another page wrote after an older save committed is what a refused newer save goes back to", async () => {
	const { ui, write, event } = typing();
	const a = pendingSave(), b = pendingSave();
	const wa = write(650, a.save);
	const wb = write(600, b.save);
	event(650);   // the older save's own echo (skipped: 600 is on its way)
	event(900);   // then another page
	a.settle(true);
	await wa;     // must not put 650 back as the value in storage
	b.settle(false);
	await assert.rejects(wb);
	assert.equal(ui.tabLimit, 900);
});

test("another page writing the same value as a pending save: a refusal goes back to that value", async () => {
	const { ui, write, event } = typing();
	const a = pendingSave();
	const wa = write(5, a.save);
	event(5);
	a.settle(false);
	await assert.rejects(wa);
	assert.equal(ui.tabLimit, 5);
});

// the open mode: one save of two storage keys, one rollback value
type Pair = { openInOwnTab : boolean, openInOwnWindow : boolean };
function openMode() {
	const writes = new OptionWrites<string, unknown>();
	const ui : Pair = { openInOwnTab: false, openInOwnWindow: false };
	const pairOpts = {
		parts: (v : unknown) => ({ ...(v as Pair) }),
		merge: (stored : unknown, part : string, value : unknown) => ({ ...(stored as Pair), [part]: value }),
	};
	const write = (value : Pair, save : () => Promise<void>) =>
		writes.write("openMode", value, { ...ui }, (v) => { Object.assign(ui, v as Pair); }, save, pairOpts);
	const event = (changes : Partial<Pair>) => {
		const c = Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, { newValue: v }]));
		for (const key of followedSettings(c, ["openInOwnTab", "openInOwnWindow"] as const, writes)) (ui as Record<string, unknown>)[key] = changes[key];
	};
	return { ui, write, event };
}

test("open mode: the echo of an older pair save does not undo a newer one", async () => {
	const { ui, write, event } = openMode();
	const a = pendingSave(), b = pendingSave();
	const wa = write({ openInOwnTab: false, openInOwnWindow: true }, a.save);
	const wb = write({ openInOwnTab: true, openInOwnWindow: false }, b.save);
	event({ openInOwnWindow: true });   // the first save's echo (the tab switch did not change)
	assert.deepEqual(ui, { openInOwnTab: true, openInOwnWindow: false });
	a.settle(true); await wa;
	event({ openInOwnTab: true, openInOwnWindow: false });
	b.settle(true); await wb;
	assert.deepEqual(ui, { openInOwnTab: true, openInOwnWindow: false });
});

test("open mode: a change from another page during a refused pair save is what it goes back to", async () => {
	const { ui, write, event } = openMode();
	const a = pendingSave();
	const wa = write({ openInOwnTab: false, openInOwnWindow: true }, a.save);
	event({ openInOwnTab: true });
	a.settle(false);
	await assert.rejects(wa);
	assert.deepEqual(ui, { openInOwnTab: true, openInOwnWindow: false });
});
