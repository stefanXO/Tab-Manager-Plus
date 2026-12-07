"use strict";

// Unit tests for src/popup/pendingJournal.ts: what a page has not written to
// the saved windows yet, applied by the background once the page is gone.
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { settleJournals, readJournal, readOutcomes, recordOutcomes, applyEdits, journalKey, isJournalKey, portName, portOf, isEmptyJournal, PORT_PREFIX, EMPTY_JOURNAL, OUTCOMES_KEY, MAX_OUTCOMES, REPAIR_MS } from "../src/popup/pendingJournal.ts";
import { PendingDeletes } from "../src/popup/pendingDelete.ts";

const tab = (index : number, url : string) => ({ index, url, title: url });
const saved = (id : string, urls : string[], extra = {}) => ({ id, name: id, color: "default", customName: true, date: 1, windowsInfo: {}, tabs: urls.map((u, i) => tab(i, u)), ...extra });

function storage() {
	return {
		sessions: {
			a: saved("a", ["https://a/1", "https://a/2", "https://a/3"]),
			b: saved("b", ["https://b/1", "https://b/1", "https://b/2"]),
		},
		layout: "blocks",
	} as Record<string, unknown>;
}
const gone = (...owners : string[]) => (o : string) => owners.includes(o);
const urls = (s : any) => s.tabs.map((t : any) => t.url);

describe("keys and ports", () => {
	test("journal keys and port names carry the owner", () => {
		assert.equal(journalKey("x1"), "pendingWrites:x1");
		assert.ok(isJournalKey(journalKey("x1")));
		assert.ok(!isJournalKey("sessions"));
		assert.equal(portName("x1", 3), PORT_PREFIX + "x1:3");
		assert.deepEqual(portOf(portName("a-b:c", 12)), { owner: "a-b:c", epoch: 12 });
		assert.equal(portOf("something-else"), null);
		assert.equal(portOf(PORT_PREFIX + "x1"), null);
		assert.equal(portOf(PORT_PREFIX + "x1:-1"), null);
		assert.ok(isEmptyJournal(EMPTY_JOURNAL));
	});
});

describe("readJournal", () => {
	test("keeps what can be applied, drops the rest", () => {
		const j = readJournal({
			deletes: [{ id: "a", name: "A", tabs: 3, urls: ["u"] }, { id: "b", name: "B", tabs: 1, indexes: [1], urls: ["https://b/1"] },
				{ id: "" }, { id: "c", indexes: [-1] }, { id: "d", indexes: [0], urls: ["x", "y"] }, { id: "e", name: "E", tabs: 2, urls: ["u", 5] },
				{ id: "f", name: "F", tabs: 1, urls: "u" }, { id: "g", name: "G", tabs: 1, token: "t1" }, null, "x"],
			at: 1234,
			epoch: 4,
			edits: [{ id: "a", name: "New", color: "color3", customName: true, token: "e1" }, { id: "a", name: 5 }, {}]
		});
		// a delete whose addresses cannot be read is dropped: without them it
		// would take whatever tabs are there now
		assert.deepEqual(j.deletes, [{ id: "a", name: "A", tabs: 3, urls: ["u"] }, { id: "b", name: "B", tabs: 1, indexes: [1], urls: ["https://b/1"] }, { id: "g", name: "G", tabs: 1, token: "t1" }]);
		assert.equal(j.at, 1234);
		assert.equal(j.epoch, 4);
		assert.deepEqual(j.edits, [{ id: "a", name: "New", color: "color3", customName: true, token: "e1" }]);
	});
	test("anything else is an empty journal", () => {
		for (const v of [undefined, null, 3, "x", [], {}]) assert.deepEqual(readJournal(v), { deletes: [], edits: [] });
	});
});

describe("applyEdits", () => {
	test("sets name, colour and custom name; the last edit wins; a missing window is skipped", () => {
		const s = storage().sessions as Record<string, any>;
		const out = applyEdits(s, [{ id: "a", name: "One", color: "color1", customName: true }, { id: "a", name: "Two", color: "color2", customName: false }, { id: "zz", name: "x", color: "y", customName: true }]);
		assert.equal(out.a.name, "Two");
		assert.equal(out.a.color, "color2");
		assert.equal(out.a.customName, false);
		assert.deepEqual(out.a.tabs, s.a.tabs);
		assert.equal(out.b, s.b);
		assert.equal(s.a.name, "a", "input untouched");
	});
});

describe("settleJournals", () => {
	test("a gone owner's deleted window is removed, the ledger told, its journal removed", () => {
		const all = { ...storage(), [journalKey("p1")]: { deletes: [{ id: "a", name: "a", tabs: 3, urls: ["https://a/1", "https://a/2", "https://a/3"], token: "t1" }], edits: [] } };
		const r = settleJournals(all, gone("p1"), 50)!;
		assert.deepEqual(Object.keys(r.set.sessions as object), ["b"]);
		// with what it did, for a late write that takes it back (repairSince)
		assert.deepEqual(r.set[OUTCOMES_KEY], { t1: { o: "applied", at: 50, w: { id: "a", urls: ["https://a/1", "https://a/2", "https://a/3"] } } });
		assert.ok(!(journalKey("p1") in r.set), "the page's journal is not written, only removed");
		assert.deepEqual(r.applied, ["t1"]);
		assert.deepEqual(r.remove, [journalKey("p1")]);
		assert.ok(!("layout" in r.set));
	});
	test("a live owner's journal is left alone", () => {
		const all = { ...storage(), [journalKey("p1")]: { deletes: [{ id: "a", name: "a", tabs: 3 }], edits: [] } };
		assert.equal(settleJournals(all, gone(), 50), null);
		assert.equal(settleJournals(all, gone("other"), 50), null);
	});
	test("deleted saved tabs go by index and address; the window is stamped as updated", () => {
		const all = { ...storage(), [journalKey("p1")]: { deletes: [{ id: "b", name: "b", tabs: 1, indexes: [1], urls: ["https://b/1"] }], edits: [] } };
		const r = settleJournals(all, gone("p1"), 77)!;
		const b = (r.set.sessions as any).b;
		assert.deepEqual(b.tabs.map((t : any) => t.index), [0, 2]);
		assert.deepEqual(urls(b), ["https://b/1", "https://b/2"]);
		assert.equal(b.updated, 77);
	});
	test("a window another tab was added to meanwhile stays (as the page's own write)", () => {
		const all = storage();
		(all.sessions as any).a.tabs.push(tab(3, "https://a/new"));
		all[journalKey("p1")] = { deletes: [{ id: "a", name: "a", tabs: 3, urls: ["https://a/1", "https://a/2", "https://a/3"] }], edits: [] };
		const r = settleJournals(all, gone("p1"), 50)!;
		assert.ok(!("sessions" in r.set), "nothing to change");
		assert.deepEqual(r.remove, [journalKey("p1")]);
	});
	test("tabs a live page still hides stay when a gone page's delete takes their window", () => {
		const all = {
			...storage(),
			[journalKey("dead")]: { deletes: [{ id: "a", name: "a", tabs: 3, urls: ["https://a/1", "https://a/2", "https://a/3"] }], edits: [] },
			[journalKey("live")]: { deletes: [{ id: "a", name: "a", tabs: 1, indexes: [1], urls: ["https://a/2"] }], edits: [] }
		};
		const r = settleJournals(all, gone("dead"), 50)!;
		assert.deepEqual(urls((r.set.sessions as any).a), ["https://a/2"]);
		assert.deepEqual(r.remove, [journalKey("dead")]);
	});
	test("names typed and not written are applied", () => {
		const all = { ...storage(), [journalKey("p1")]: { deletes: [], edits: [{ id: "b", name: "Receipts", color: "color9", customName: true }] } };
		const r = settleJournals(all, gone("p1"), 50)!;
		assert.equal((r.set.sessions as any).b.name, "Receipts");
		assert.equal((r.set.sessions as any).b.color, "color9");
		assert.equal((r.set.sessions as any).b.updated, undefined, "a name is no change of the tabs");
	});
	test("an empty journal of a gone owner is only removed", () => {
		const all = { ...storage(), [journalKey("p1")]: EMPTY_JOURNAL };
		assert.deepEqual(settleJournals(all, gone("p1"), 50), { set: {}, remove: [journalKey("p1")], applied: [] });
	});
	test("a delete of a window that is gone, or no saved windows at all, writes no saved windows", () => {
		const j = { deletes: [{ id: "zz", name: "zz", tabs: 1 }], edits: [] };
		assert.deepEqual(settleJournals({ ...storage(), [journalKey("p1")]: j }, gone("p1"), 50), { set: {}, remove: [journalKey("p1")], applied: [] });
		assert.deepEqual(settleJournals({ [journalKey("p1")]: j }, gone("p1"), 50), { set: {}, remove: [journalKey("p1")], applied: [] });
	});
	test("a delete the page took back (Undo) before it closed is not applied", () => {
		const all = { ...storage(), [journalKey("p1")]: { deletes: [
			{ id: "a", name: "a", tabs: 3, urls: ["https://a/1", "https://a/2", "https://a/3"], token: "undone" },
			{ id: "b", name: "b", tabs: 1, indexes: [2], urls: ["https://b/2"], token: "kept" }], edits: [] } };
		const r = settleJournals(all, gone("p1"), 50, new Set(["undone"]))!;
		const sessions = r.set.sessions as any;
		assert.deepEqual(Object.keys(sessions), ["a", "b"]);
		assert.deepEqual(urls(sessions.b), ["https://b/1", "https://b/1"]);
		assert.deepEqual(r.remove, [journalKey("p1")]);
		// the Undo is recorded with the write: it holds after a restart
		assert.deepEqual(r.set[OUTCOMES_KEY], { undone: { o: "withdrawn", at: 50 }, kept: { o: "applied", at: 50 } });
	});
	test("the ledger: an Undo is never applied, applied saved tabs not again, an applied name or whole window again", () => {
		const all = { ...storage(), [OUTCOMES_KEY]: { done: { o: "applied", at: 1, e: { id: "a", name: "Named", color: "c", customName: true, was: { name: "a", color: "default", customName: true } } }, undone: { o: "withdrawn", at: 1 }, whole: { o: "applied", at: 1 } },
			[journalKey("p1")]: { deletes: [
				{ id: "a", name: "a", tabs: 3, urls: ["https://a/1", "https://a/2", "https://a/3"], token: "undone" },
				{ id: "b", name: "b", tabs: 1, indexes: [2], urls: ["https://b/2"], token: "done" }],
				edits: [{ id: "a", name: "Named", color: "c", customName: true, token: "done" }] } };
		const r = settleJournals(all, gone("p1"), 50)!;
		const sessions = r.set.sessions as any;
		assert.equal(sessions.a.name, "Named", "a late write took the name back: applied again");
		assert.equal(sessions.a.tabs.length, 3, "the Undo holds");
		assert.deepEqual(urls(sessions.b), urls((storage().sessions as any).b), "an applied saved tab is not taken again");
		assert.ok(!(OUTCOMES_KEY in r.set), "the ledger already has them");
		// a whole window back after a late write goes again
		const again = { ...storage(), [OUTCOMES_KEY]: { whole: { o: "applied", at: 1 } },
			[journalKey("p1")]: { deletes: [{ id: "a", name: "a", tabs: 3, urls: ["https://a/1", "https://a/2", "https://a/3"], token: "whole" }], edits: [] } };
		assert.ok(!(settleJournals(again, gone("p1"), 50)!.set.sessions as any).a);
	});

	test("a live page's delete that the ledger has as applied or withdrawn keeps nothing back", () => {
		const all = { ...storage(), [OUTCOMES_KEY]: { old: { o: "applied", at: 1 } },
			[journalKey("dead")]: { deletes: [{ id: "a", name: "a", tabs: 3, urls: ["https://a/1", "https://a/2", "https://a/3"] }], edits: [] },
			[journalKey("live")]: { deletes: [{ id: "a", name: "a", tabs: 1, indexes: [1], urls: ["https://a/2"], token: "old" }], edits: [] } };
		const r = settleJournals(all, gone("dead"), 50)!;
		assert.ok(!(r.set.sessions as any).a, "the whole window goes");
	});
	test("dead() gets the journal (its epoch)", () => {
		const all = { ...storage(), [journalKey("p1")]: { deletes: [{ id: "a", name: "a", tabs: 3 }], edits: [], epoch: 3 } };
		assert.equal(settleJournals(all, (o, j) => o === "p1" && j.epoch! <= 2, 50), null);
		assert.ok(settleJournals(all, (o, j) => o === "p1" && j.epoch! <= 3, 50));
	});
	test("a journal of a browser that was closed for days is still applied (nothing could change meanwhile)", () => {
		const now = 30 * 24 * 60 * 60 * 1000;
		const all = { ...storage(),
			[journalKey("old")]: { deletes: [{ id: "a", name: "a", tabs: 3, urls: ["https://a/1", "https://a/2", "https://a/3"] }], edits: [{ id: "b", name: "Old", color: "c", customName: true }], at: 1000 } };
		const r = settleJournals(all, gone("old"), now)!;
		const sessions = r.set.sessions as any;
		assert.ok(!sessions.a, "the delete is applied");
		assert.equal(sessions.b.name, "Old");
	});
	test("tabs pending in two gone pages go once each, never a look-alike the user kept", () => {
		const all = storage();
		(all.sessions as any).b = saved("b", ["https://dup", "https://y", "https://dup"]);
		all[journalKey("p1")] = { deletes: [{ id: "b", name: "b", tabs: 1, indexes: [0], urls: ["https://dup"], token: "t1" }], edits: [] };
		all[journalKey("p2")] = { deletes: [{ id: "b", name: "b", tabs: 2, indexes: [0, 1], urls: ["https://dup", "https://y"], token: "t2" }], edits: [] };
		const r = settleJournals(all, gone("p1", "p2"), 50)!;
		const b = (r.set.sessions as any).b;
		assert.deepEqual(b.tabs.map((t : any) => [t.index, t.url]), [[2, "https://dup"]]);
	});
	test("the same saved tab pending in two gone pages goes once", () => {
		const all = storage();
		(all.sessions as any).b = saved("b", ["https://dup", "https://dup", "https://x"]);
		const d = { id: "b", name: "b", tabs: 1, indexes: [1], urls: ["https://dup"] };
		all[journalKey("p1")] = { deletes: [{ ...d, token: "t1" }], edits: [] };
		all[journalKey("p2")] = { deletes: [{ ...d, token: "t2" }], edits: [] };
		const r = settleJournals(all, gone("p1", "p2"), 50)!;
		assert.deepEqual(urls((r.set.sessions as any).b), ["https://dup", "https://x"]);
	});
	test("never changes what it is given", () => {
		const all = { ...storage(), [journalKey("p1")]: { deletes: [{ id: "b", name: "b", tabs: 1, indexes: [1] }], edits: [{ id: "a", name: "X", color: "c", customName: true }] } };
		const before = JSON.stringify(all);
		settleJournals(all, gone("p1"), 50);
		assert.equal(JSON.stringify(all), before);
	});
});

describe("the ledger", () => {
	test("readOutcomes keeps applied and withdrawn entries", () => {
		assert.deepEqual(readOutcomes({ a: { o: "applied", at: 2 }, b: { o: "withdrawn" }, c: { o: "x", at: 1 }, d: 5 }), { a: { o: "applied", at: 2 }, b: { o: "withdrawn", at: 0 } });
		for (const v of [undefined, null, 3, []]) assert.deepEqual(readOutcomes(v), {});
	});
	test("recordOutcomes keeps the first outcome of a token and the newest entries", () => {
		const l = { a: { o: "applied" as const, at: 1 } };
		assert.equal(recordOutcomes(l, ["a"], "withdrawn", 5), null, "an applied delete stays applied");
		assert.deepEqual(recordOutcomes(l, ["a", "b"], "withdrawn", 5), { a: { o: "applied", at: 1 }, b: { o: "withdrawn", at: 5 } });
		const many = Object.fromEntries(Array.from({ length: MAX_OUTCOMES }, (_, i) => ["t" + i, { o: "applied" as const, at: i }]));
		const out = recordOutcomes(many, ["new"], "applied", 10000)!;
		assert.equal(Object.keys(out).length, MAX_OUTCOMES);
		assert.ok("new" in out);
		assert.ok(!("t0" in out), "the oldest goes");
	});
});

describe("repair after a late write", () => {
	const ledger = { w1: { o: "applied", at: 1000, w: { id: "a", urls: ["https://a/1", "https://a/2", "https://a/3"] } },
		e1: { o: "applied", at: 1000, e: { id: "b", name: "Receipts", color: "color2", customName: true, was: { name: "b", color: "default", customName: true } } },
		old: { o: "applied", at: 10, w: { id: "b" } } };
	test("whole windows and names applied since repairSince go again; older ones not", () => {
		const all = { ...storage(), [OUTCOMES_KEY]: ledger, [journalKey("p1")]: { deletes: [], edits: [] } };
		const r = settleJournals(all, gone("p1"), 2000, new Set(), 500)!;
		const sessions = r.set.sessions as any;
		assert.ok(!sessions.a, "the whole window goes again");
		assert.equal(sessions.b.name, "Receipts");
		assert.equal(sessions.b.tabs.length, 3, "the old entry is not repaired");
	});
	test("without repairSince nothing from the ledger is applied", () => {
		const all = { ...storage(), [OUTCOMES_KEY]: ledger, [journalKey("p1")]: { deletes: [], edits: [] } };
		assert.ok(!("sessions" in settleJournals(all, gone("p1"), 2000)!.set));
	});
	test("a window with tabs the delete never saw is not repaired away", () => {
		const all = { ...storage(), [OUTCOMES_KEY]: ledger, [journalKey("p1")]: { deletes: [], edits: [] } };
		(all.sessions as any).a.tabs.push(tab(3, "https://a/new"));
		const r = settleJournals(all, gone("p1"), 2000, new Set(), 500)!;
		assert.ok((r.set.sessions as any).a);
	});
	test("a name set again only where the late write put back the name of before, not over a newer rename", () => {
		const all = { ...storage(), [OUTCOMES_KEY]: ledger, [journalKey("p1")]: { deletes: [], edits: [] } };
		(all.sessions as any).b.name = "Taxes";
		const r = settleJournals(all, gone("p1"), 2000, new Set(), 500)!;
		assert.equal((r.set.sessions as any).b.name, "Taxes");
	});
	test("a first apply records the look it replaced", () => {
		const all = { ...storage(), [journalKey("p1")]: { deletes: [], edits: [{ id: "b", name: "New", color: "color1", customName: true, token: "t" }] } };
		const r = settleJournals(all, gone("p1"), 5)!;
		assert.deepEqual((r.set[OUTCOMES_KEY] as any).t.e.was, { name: "b", color: "default", customName: true });
	});
	test("what an entry did is dropped from the ledger after REPAIR_MS", () => {
		const out = recordOutcomes(ledger as any, ["n"], "applied", 1000 + REPAIR_MS + 1)!;
		assert.deepEqual(out.w1, { o: "applied", at: 1000 });
		assert.deepEqual(out.n, { o: "applied", at: 1000 + REPAIR_MS + 1 });
		assert.deepEqual(readOutcomes({ x: { o: "applied", at: 1, w: { id: "a", urls: [1] } } }), { x: { o: "applied", at: 1 } });
	});
});

describe("PendingDeletes.unwritten", () => {
	test("pending and queued items, not the ones whose write started", async () => {
		let release : () => void = () => {};
		const p = new PendingDeletes({
			commit: (items) => new Promise<void>((ok) => { release = () => { p.claim(items); ok(); }; }),
			onChange: () => {},
			timers: { now: () => 0, setTimeout: () => 0, clearTimeout: () => {} }
		});
		p.add({ id: "a", name: "a", tabs: 1 });
		assert.deepEqual(p.unwritten().map((i) => i.id), ["a"]);
		p.flush();
		// queued, its write not started: still unwritten
		assert.deepEqual(p.unwritten().map((i) => i.id), ["a"]);
		p.add({ id: "b", name: "b", tabs: 1 });
		assert.deepEqual(p.unwritten().map((i) => i.id).sort(), ["a", "b"]);
		// the write of "a" starts (claim): no longer in the journal
		release();
		assert.deepEqual(p.unwritten().map((i) => i.id), ["b"]);
		p.undo();
		assert.deepEqual(p.unwritten(), []);
	});
	test("forget lets items go without writing them; an empty batch goes", () => {
		const commits : string[][] = [];
		const p = new PendingDeletes({
			commit: (items) => { commits.push(items.map((i) => i.id)); },
			onChange: () => {},
			timers: { now: () => 0, setTimeout: () => 0, clearTimeout: () => {} }
		});
		p.add({ id: "a", name: "a", tabs: 1 });
		p.add({ id: "b", name: "b", tabs: 1 });
		p.add({ id: "c", name: "c", tabs: 1 }, null);
		p.forget((i) => i.id !== "b");
		assert.deepEqual(p.items.map((i) => i.id), ["b"]);
		assert.equal(p.groups.length, 1);
		p.flush();
		assert.deepEqual(commits, [["b"]]);
	});
});
