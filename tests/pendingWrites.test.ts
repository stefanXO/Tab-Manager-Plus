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
// time enough for a settle after a close (CLOSE_GRACE and the storage calls)
const SETTLE_WAIT = 1500;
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
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(b.sessions.a, undefined);
		assert.deepEqual(journals(b), [], "the journal is removed");
	});
	test("an Undo before the close keeps the window", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await idle();
		page.undo();
		page.close(true);
		await b.clock.advance(SETTLE_WAIT);
		assert.deepEqual(urls(b, "a"), ["https://a/1", "https://a/2"]);
	});
	test("the page's own write when the countdown ends; the port closes after", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await b.clock.advance(UNDO_MS + SETTLE_WAIT);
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
		await b.clock.advance(SETTLE_WAIT);
		b.storage.before = null;
		await b.clock.advance(SETTLE_WAIT);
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
		await b.clock.advance(SETTLE_WAIT);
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
		page.thaw("event");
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
		await b.clock.advance(SETTLE_WAIT);
		assert.ok(b.storage.data[journalKey(page.keeper.owner)], "the new journal landed");
		b.releaseConnects();
		await b.clock.advance(SETTLE_WAIT);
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
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(b.sessions.a, undefined);
		assert.deepEqual(urls(b, "b"), ["https://b/1", "https://dup", "https://dup"], "the live page's delete waits");
		assert.ok(b.storage.data[journalKey(other.keeper.owner)]);
		await b.clock.advance(UNDO_MS);
		assert.deepEqual(urls(b, "b"), ["https://dup", "https://dup"]);
	});

	test("a frozen page whose countdown runs out before the ledger reaches it does not delete again", async () => {
		const { b, page } = await setup([["b", ["https://x", "https://dup", "https://dup"]]]);
		page.delete("b", [1]);
		await idle();
		page.frozen = true;
		b.stopBackground();
		b.startBackground();
		await b.clock.advance(SWEEP_DELAY + UNDO_MS);
		assert.deepEqual(urls(b, "b"), ["https://x", "https://dup"], "applied once");
		// it read the saved windows again (they are what it shows), not the
		// ledger yet; its countdown runs first
		await page.saved.sync();
		page.thaw("timer", ["event", "port"]);
		await b.clock.advance(SETTLE_WAIT);
		assert.deepEqual(urls(b, "b"), ["https://x", "https://dup"], "the look-alike stays");
	});
	test("a frozen page that missed the ledger change lets go of what was applied when its port opens again", async () => {
		const { b, page } = await setup();
		page.delete("a");
		page.pending.hold(true);
		await idle();
		page.frozen = true;
		b.stopBackground();
		b.startBackground();
		await b.clock.advance(SWEEP_DELAY + 100);
		assert.equal(b.sessions.a, undefined, "applied by the background");
		// its storage events are lost; the port's close (the stop) reaches it
		page.thaw("event", true);
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(page.pending.items.length, 0, "no Undo notice for a delete that is done");
	});
});

describe("review round 3", () => {
	test("a late write that takes a typed name back is set right again (the name's own write is lost)", async () => {
		const { b, page } = await setup();
		page.delete("a");
		page.type("b", "Receipts", "name1");
		await idle();
		let held : (() => void) | null = null;
		b.storage.before = (op) => {
			if (op.who !== page.who || op.op !== "set") return;
			// the first write of the close (the deletes, from the copy) waits
			// until the background applied the journal; the name's write is lost
			if (!held) return new Promise<void>((ok) => { held = ok; });
			return new Promise<void>(() => {});
		};
		page.close();
		for (let i = 0; i < 20 && !b.storage.ops.some((o) => o.who === "bg" && o.op === "remove"); i++) await b.clock.advance(50);
		assert.equal(b.sessions.b.name, "Receipts", "applied by the background");
		held!();
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(b.sessions.a, undefined);
		assert.equal(b.sessions.b.name, "Receipts", "the name holds after the late write");
		assert.deepEqual(journals(b), []);
	});
	test("an Undo while the port is down and the journal empty reaches the background (the page closes before its write lands)", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await idle();
		// the background stops within 1 s of the port opening: the page waits before the next port
		b.stopBackground();
		b.startBackground();
		await idle();
		assert.equal((page.keeper as unknown as { port : unknown }).port, null, "port down");
		b.storage.drop.add(page.who);
		page.undo();
		await idle();
		page.close();
		await b.clock.advance(SWEEP_DELAY + 100);
		assert.deepEqual(urls(b, "a"), ["https://a/1", "https://a/2"]);
	});
	test("a late write landing just before the background removes the journal is applied (compare before remove)", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await idle();
		let held : (() => void) | null = null;
		let keyed = 0;
		b.storage.before = (op) => {
			if (op.who === page.who && op.op === "set") {
				// the name's journal write waits; the close's own writes are lost
				if (!held) return new Promise<void>((ok) => { held = ok; });
				if (!page.closed) return;
				return new Promise<void>(() => {});
			}
			// the background's read right before the remove (its only keyed read)
			if (op.who === "bg" && op.op === "get" && op.keys !== null && ++keyed === 1 && held) { held(); return idle(); }
		};
		page.type("b", "Receipts", "name1");
		page.close();
		await b.clock.advance(SETTLE_WAIT);
		b.storage.before = null;
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(b.sessions.b.name, "Receipts");
		assert.deepEqual(journals(b), []);
	});
	test("a late write landing after the remove is settled too (storage change)", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await idle();
		let held : (() => void) | null = null;
		b.storage.before = (op) => {
			if (op.who === page.who && op.op === "set" && !held) return new Promise<void>((ok) => { held = ok; });
		};
		page.type("b", "Receipts", "name1");
		page.close();
		for (let i = 0; i < 20 && !b.storage.ops.some((o) => o.who === "bg" && o.op === "remove"); i++) await b.clock.advance(50);
		await idle();
		b.storage.before = null;
		held!();
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(b.sessions.b.name, "Receipts");
		assert.deepEqual(journals(b), [], "no journal waits for the next start");
	});
	test("a live page's write landing between the background's read and its re-read is kept (compare before write)", async () => {
		const { b, page } = await setup([["a", ["https://a/1"]], ["b", ["https://b/1"]], ["c", ["https://c/1"]]]);
		const other = b.openPage();
		await other.load();
		page.delete("a");
		page.pending.hold(true);
		await idle();
		// the other page deletes "c"; its countdown write waits
		other.delete("c");
		let held : (() => void) | null = null;
		let full = 0;
		b.storage.before = (op) => {
			if (op.who === other.who && op.op === "set" && op.keys!.includes("sessions") && !held) return new Promise<void>((ok) => { held = ok; });
			// the background's re-read before its write (its second full read)
			if (op.who === "bg" && op.op === "get" && op.keys === null && ++full === 2 && held) { held(); return idle(); }
		};
		await b.clock.advance(UNDO_MS + 10);
		page.close(true);
		await b.clock.advance(SETTLE_WAIT);
		b.storage.before = null;
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(b.sessions.a, undefined, "the closed page's delete");
		assert.equal(b.sessions.c, undefined, "the live page's own delete stays done");
	});
});

describe("Copilot on cba23b5", () => {
	test("a port that opens while the background settles the closed one keeps the journal (live re-checked before the write)", async () => {
		const { b, page } = await setup();
		page.delete("a");
		page.pending.hold(true);
		await b.clock.advance(2000);
		// page writes wait (its journal keeps the old epoch); the new port
		// reaches the background only once it read what it builds on
		const heldWrites : (() => void)[] = [];
		let full = 0;
		b.storage.before = (op) => {
			if (op.who === page.who && op.op === "set") return new Promise<void>((ok) => { heldWrites.push(ok); });
			if (op.who === "bg" && op.op === "get" && op.keys === null && ++full === 2) b.releaseConnects();
		};
		b.heldConnects = [];
		b.dropPorts();
		await b.clock.advance(SETTLE_WAIT);
		b.storage.before = null;
		b.releaseConnects();
		for (const ok of heldWrites) ok();
		await b.clock.advance(SETTLE_WAIT);
		assert.ok(b.sessions.a, "not applied while the page counts down");
	});
	test("a journal is stamped with the port open now: a reconnect rewrites the epoch", async () => {
		const { b, page } = await setup();
		page.delete("a");
		page.pending.hold(true);
		await b.clock.advance(2000);
		b.dropPorts();
		await b.clock.advance(2000);
		assert.equal((b.storage.data[journalKey(page.keeper.owner)] as { epoch : number }).epoch, 2);
		// dropped again; the next port does not reach the background in time
		b.heldConnects = [];
		b.dropPorts();
		await b.clock.advance(SETTLE_WAIT);
		assert.ok(b.sessions.a, "not applied while the page counts down");
		b.releaseConnects();
		await b.clock.advance(SETTLE_WAIT);
	});
	test("a live page's delete that starts after the background's first read is kept back (keep re-read)", async () => {
		const { b, page } = await setup([["a", ["https://a/1", "https://a/2"]], ["b", ["https://b/1"]]]);
		const other = b.openPage();
		await other.load();
		page.delete("a");
		page.pending.hold(true);
		await idle();
		let started = false;
		b.storage.before = (op) => {
			// right after the background's first read, the other page deletes a saved tab of "a"
			if (op.who === "bg" && op.op === "get" && op.keys === null && !started) {
				started = true;
				setImmediate(() => { other.delete("a", [1]); other.pending.hold(true); });
				return;
			}
			// the re-read: the other page's journal has landed by then
			if (op.who === "bg" && op.op === "get" && op.keys === null) return idle();
		};
		page.close(true);
		await b.clock.advance(SETTLE_WAIT);
		b.storage.before = null;
		await b.clock.advance(SETTLE_WAIT);
		assert.deepEqual(urls(b, "a"), ["https://a/2"], "the tab the other page hides stays for its Undo");
		other.undo();
		await b.clock.advance(UNDO_MS + 100);
		assert.deepEqual(urls(b, "a"), ["https://a/2"]);
	});
});

describe("Copilot on e221078", () => {
	// the close's own write of the page, held until the background applied and removed its journal
	function holdFirstWrite(b : FakeBrowser, who : string) {
		const h = { release: () => {} };
		let held = false;
		b.storage.before = (op) => {
			if (op.who === who && op.op === "set" && !held) { held = true; return new Promise<void>((ok) => { h.release = ok; }); }
		};
		return h;
	}
	const removed = async (b : FakeBrowser, n = 1) => { for (let i = 0; i < 50 && b.storage.ops.filter((o) => o.who === "bg" && o.op === "remove").length < n; i++) await b.clock.advance(50); };

	test("one page: the close's late write with an empty journal keeps the delete (it carries it)", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await idle();
		const h = holdFirstWrite(b, page.who);
		page.close();
		await removed(b);
		h.release();
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(b.sessions.a, undefined);
		assert.deepEqual(journals(b), []);
	});
	test("two pages: one page's late write from a copy of before does not bring back what the other's journal deleted", async () => {
		const { b, page } = await setup([["a", ["https://a/1"]], ["b", ["https://b/1"]], ["c", ["https://c/1"]]]);
		const other = b.openPage();
		await other.load();
		page.delete("a");
		other.delete("b");
		other.type("c", "Receipts", "name1");
		await idle();
		const h = holdFirstWrite(b, page.who);
		// both close at once; the other page's writes are lost
		other.close(true);
		page.close();
		await removed(b, 2);
		assert.equal(b.sessions.b, undefined);
		h.release();
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(b.sessions.a, undefined);
		assert.equal(b.sessions.b, undefined, "the late write's copy had b: deleted again");
		assert.equal(b.sessions.c.name, "Receipts", "the late write's copy had the old name: set again");
		assert.deepEqual(journals(b), []);
	});
	test("a port dropped by the browser: the page's next port, a moment later, keeps its journal (settle waits)", async () => {
		const { b, page } = await setup();
		page.delete("a");
		page.pending.hold(true);
		await b.clock.advance(2000);
		// the new port reaches the background only once it writes, or 50 ms later
		b.heldConnects = [];
		// the page's writes (its journal stamped with the new port) wait too
		const writes : (() => void)[] = [];
		b.storage.before = (op) => {
			if (op.who === page.who && op.op === "set") return new Promise<void>((ok) => { writes.push(ok); });
			if (op.who === "bg" && op.op === "set") b.releaseConnects();
		};
		b.dropPorts();
		await b.clock.advance(50);
		b.releaseConnects();
		await b.clock.advance(50);
		for (const ok of writes.splice(0)) ok();
		b.storage.before = null;
		for (const ok of writes.splice(0)) ok();
		await b.clock.advance(SETTLE_WAIT);
		assert.ok(b.sessions.a, "not applied while the page counts down");
		page.undo();
		page.close();
		await b.clock.advance(SETTLE_WAIT);
		assert.ok(b.sessions.a);
	});
});

describe("Copilot on bb6d40e", () => {
	test("685: a name the background applied is not set again over a newer rename (late write)", async () => {
		const { b, page } = await setup([["a", ["https://a/1"]], ["c", ["https://c/1"]]]);
		const other = b.openPage();
		await other.load();
		page.type("c", "Receipts", "name1");
		await idle();
		page.close(true);
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(b.sessions.c.name, "Receipts");
		// another page renames it since
		await other.load();
		await other.saved.mutate((s) => ({ ...s, c: { ...s.c, name: "Taxes" } }));
		await b.clock.advance(SETTLE_WAIT);
		// a late write of the closed page (its journal)
		await b.storage.area("late").set({ [journalKey(page.keeper.owner)]: { deletes: [], edits: [], epoch: 1, at: b.clock.now() } });
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(b.sessions.c.name, "Taxes", "the newer rename stays");
	});
	test("822: a live page's journal write landing while its port is down (dropped) does not apply its deletes", async () => {
		const { b, page } = await setup();
		page.delete("a");
		page.pending.hold(true);
		await b.clock.advance(2000);
		// its next journal write (a second delete) waits; the port drops; the next port is slow
		const held : (() => void)[] = [];
		b.storage.before = (op) => { if (op.who === page.who && op.op === "set") return new Promise<void>((ok) => { held.push(ok); }); };
		page.delete("b", [0]);
		await idle();
		b.heldConnects = [];
		b.dropPorts();
		await idle();
		b.storage.before = null;
		// the write of before the drop (stamped with the old port) lands
		held[0]();
		await b.clock.advance(50);
		b.releaseConnects();
		for (const ok of held.slice(1)) ok();
		await b.clock.advance(SETTLE_WAIT);
		assert.ok(b.sessions.a, "not applied while the page counts down");
		assert.equal(b.sessions.b.tabs.length, 3);
	});
	test("609: an Undo the stopped background never recorded is sent on the next port (journal already empty)", async () => {
		const { b, page } = await setup();
		page.delete("a");
		await idle();
		// the page's writes from now on never land (it is about to close)
		b.storage.before = (op) => { if (op.who === page.who && op.op === "set") return new Promise<void>(() => {}); };
		page.undo();
		// the background stops before the Undo on the port reached it
		b.stopBackground();
		b.startBackground();
		await b.clock.advance(SETTLE_WAIT);
		page.close();
		await b.clock.advance(SWEEP_DELAY + SETTLE_WAIT);
		assert.deepEqual(urls(b, "a"), ["https://a/1", "https://a/2"]);
	});
	test("535: a write that does not change the journal lands after the close: the delete holds", { todo: "fix held: scope of PR #330 to be decided (TAB311)" }, async () => {
		const { b, page } = await setup();
		page.delete("a");
		await idle();
		// a rename of "b" (its write carries no journal: unchanged) waits; the close's own write never lands
		let release = () => {};
		let n = 0;
		b.storage.before = (op) => {
			if (op.who !== page.who || op.op !== "set") return;
			if (++n === 1) return new Promise<void>((ok) => { release = ok; });
			return new Promise<void>(() => {});
		};
		void page.saved.mutate((s) => ({ ...s, b: { ...s.b, name: "Bills" } })).catch(() => {});
		await idle();
		page.close();
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(b.sessions.a, undefined, "applied by the background");
		release();
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(b.sessions.a, undefined, "the late write does not bring it back");
	});
	test("770: a frozen page that let go of applied deletes does not write its old copy back", { todo: "fix held: scope of PR #330 to be decided (TAB311)" }, async () => {
		const { b, page } = await setup();
		page.delete("a");
		page.pending.hold(true);
		await idle();
		page.frozen = true;
		b.stopBackground();
		b.startBackground();
		await b.clock.advance(SWEEP_DELAY + SETTLE_WAIT);
		assert.equal(b.sessions.a, undefined);
		page.thaw("event", true);
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(page.pending.items.length, 0);
		// an unrelated rename on the page
		await page.saved.mutate((s) => ({ ...s, b: { ...s.b, name: "Bills" } }));
		await b.clock.advance(SETTLE_WAIT);
		assert.equal(b.sessions.b.name, "Bills");
		assert.equal(b.sessions.a, undefined, "the deleted window stays deleted");
	});
});
