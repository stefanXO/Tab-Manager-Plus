"use strict";

// The pending writes of a Tab Manager page and the background, run together
// against a fake browser (tests/fakeBrowser.ts): the page's journal and port
// (src/popup/journalKeeper.ts), the background that alone applies or drops
// what a page that is gone left (src/service_worker/background/
// pendingWritesCore.ts), stopped workers, lost and refused writes, late
// writes, frozen pages.
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { FakeBrowser, savedWindows, idle } from "./fakeBrowser.ts";
import { SWEEP_DELAY } from "../src/service_worker/background/pendingWritesCore.ts";
import { UNDO_MS } from "../src/popup/pendingDelete.ts";
import { journalKey, OUTCOMES_KEY } from "../src/popup/pendingJournal.ts";

async function setup(specs : [string, string[]][] = [["a", ["https://a/1", "https://a/2"]], ["b", ["https://b/1", "https://dup", "https://dup"]]]) {
	const b = new FakeBrowser();
	b.storage.data.sessions = savedWindows(...specs);
	b.startBackground();
	const page = b.openPage();
	await page.load();
	return { b, page };
}

const urls = (b : FakeBrowser, id : string) => b.sessions[id]?.tabs.map((t) => t.url);
const journals = (b : FakeBrowser) => Object.keys(b.storage.data).filter((k) => k.startsWith("pendingWrites:"));

describe("what holds already", () => {
	test("a delete still counting down is applied by the background when the page closes", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await idle();
		page.close(true);
		await b.clock.advance(100);
		assert.equal(b.sessions.a, undefined);
		assert.deepEqual(journals(b), [], "the journal is removed");
	});
	test("an Undo before the close keeps the window", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await idle();
		page.undo();
		page.close(true);
		await b.clock.advance(100);
		assert.deepEqual(urls(b, "a"), ["https://a/1", "https://a/2"]);
	});
	test("the page's own write when the countdown ends; the port closes after", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await b.clock.advance(UNDO_MS + 100);
		assert.equal(b.sessions.a, undefined);
		assert.deepEqual(journals(b), []);
		assert.deepEqual(b.errors, []);
	});
});

describe("the faults of the two-writer design", () => {
	test("background stops after hearing an Undo, the page's own write of it is lost: the window stays", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await idle();
		// the page's next writes are lost (it is about to close)
		b.storage.drop.add(page.who);
		page.undo();
		await idle();
		// the Undo reached the background on the port; then it stops
		b.stopBackground();
		page.close(true);
		await idle();
		b.startBackground();
		await b.clock.advance(SWEEP_DELAY + 100);
		assert.deepEqual(urls(b, "a"), ["https://a/1", "https://a/2"], "the Undo held");
		assert.deepEqual(journals(b), []);
	});
	test("an Undo whose port is down: withdraw is kept and sent on the next port", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await idle();
		b.stopBackground();
		await idle();
		b.storage.refuse.add(page.who);
		page.undo();
		await idle();
		b.storage.refuse.delete(page.who);
		b.storage.drop.add(page.who);
		b.startBackground();
		// the refused write is tried again: a new port, which carries the Undo
		await b.clock.advance(1100);
		page.close(true);
		await b.clock.advance(SWEEP_DELAY + 100);
		assert.deepEqual(urls(b, "a"), ["https://a/1", "https://a/2"]);
		assert.equal(b.outcomes[Object.keys(b.outcomes)[0]]?.o, "withdrawn");
	});
	test("a late write of the closed page landing between the background's read and remove is applied, not lost", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await idle();
		let held : (() => void) | null = null;
		let released = false;
		b.storage.before = (op) => {
			// the name the page typed last: its write waits ...
			if (op.who === page.who && op.op === "set" && !released) return new Promise<void>((ok) => { held = ok; });
			// ... and lands right after the background read the journal
			if (op.who === "bg" && op.op === "get" && op.keys !== null && held && !released) { released = true; held(); return idle(); }
		};
		page.type("b", "Receipts", "name1");
		page.close();
		await b.clock.advance(200);
		b.storage.before = null;
		await b.clock.advance(200);
		assert.equal(b.sessions.a, undefined);
		assert.equal(b.sessions.b.name, "Receipts", "the late name is applied");
		assert.deepEqual(journals(b), []);
	});
	test("a live page whose port cannot reach the background keeps its delete (it answers the sweep)", async () => {
		const { b, page } = await setup();
		page.delete("a");
		// the mouse over the notice holds the countdown
		page.pending.hold(true);
		await idle();
		// the background stops; when it is back the page's ports close at once
		// for a while, so it waits longer and longer before the next one
		b.stopBackground();
		b.startBackground();
		b.unreachable = true;
		await b.clock.advance(20000);
		b.unreachable = false;
		await b.clock.advance(SWEEP_DELAY + 100);
		assert.ok(b.sessions.a, "not applied while the page counts down");
		// the page is reachable again and its Undo works
		page.undo();
		await idle();
		page.close(true);
		await b.clock.advance(100);
		assert.deepEqual(urls(b, "a"), ["https://a/1", "https://a/2"]);
	});
	test("a frozen page whose journal the background applied does not delete again when it wakes", async () => {
		const { b, page } = await setup([["b", ["https://x", "https://dup", "https://dup"]]]);
		page.delete("b", [1]);
		await idle();
		page.frozen = true;
		b.stopBackground();
		b.startBackground();
		await b.clock.advance(SWEEP_DELAY + 100);
		assert.deepEqual(urls(b, "b"), ["https://x", "https://dup"], "applied once");
		page.frozen = false;
		page.storageChanged([OUTCOMES_KEY, "sessions"]);
		await b.clock.advance(UNDO_MS + 100);
		assert.deepEqual(urls(b, "b"), ["https://x", "https://dup"], "the look-alike stays");
		assert.equal(page.pending.items.length, 0);
	});
	test("a port that closes idle and a delete right after: the new journal is not applied", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await b.clock.advance(UNDO_MS + 100);
		assert.equal(b.sessions.a, undefined);
		// the next delete's write lands before the background hears of the new port
		const port = (page.keeper as unknown as { port : unknown }).port;
		assert.equal(port, null, "the idle port closed");
		b.heldConnects = [];
		page.delete("b");
		await b.clock.advance(100);
		assert.ok(b.storage.data[journalKey(page.keeper.owner)], "the new journal landed");
		b.releaseConnects();
		await b.clock.advance(100);
		assert.ok(b.sessions.b, "still counting down");
		page.undo();
		await b.clock.advance(UNDO_MS + 100);
		assert.ok(b.sessions.b);
	});
	test("two pages: a gone page's applied delete is in the ledger once", async () => {
		const { b, page } = await setup();
		const other = b.openPage();
		await other.load();
		page.delete("a");
		other.delete("b", [0]);
		await idle();
		page.close(true);
		await b.clock.advance(100);
		assert.equal(b.sessions.a, undefined);
		assert.deepEqual(urls(b, "b"), ["https://b/1", "https://dup", "https://dup"], "the live page's delete waits");
		assert.ok(b.storage.data[journalKey(other.keeper.owner)]);
		await b.clock.advance(UNDO_MS);
		assert.deepEqual(urls(b, "b"), ["https://dup", "https://dup"]);
	});
});
