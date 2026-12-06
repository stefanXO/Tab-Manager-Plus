"use strict";

// Unit tests for OptionWrites in src/popup/optionWrites.ts: an option shows its
// new value at once and saves it; a refused save shows the last saved value
// again, even when several saves of the same option overlap.
// Run with: npm test  (== node --test tests/)

import { test } from "node:test";
import assert from "node:assert/strict";
import { OptionWrites } from "../src/popup/optionWrites.ts";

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

test("the older save went through, the newer one is refused: back to the older value", async () => {
	const { ui, write } = option(800);
	const a = pendingSave(), b = pendingSave();
	const wa = write(650, a.save);
	const wb = write(600, b.save);
	a.settle(true);
	assert.equal(await wa, true);
	b.settle(false);
	await assert.rejects(wb);
	assert.equal(ui.shown, 650);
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