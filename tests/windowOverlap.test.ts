"use strict";

// The loose match: a window whose tabs are no longer exactly the stored ones
// still gets its name back when enough of them are (helpers/windows.ts:
// windowSketch, overlapScore, overlapBar, matchOrphans' last pass, reconcile).
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { windowSketch, overlapScore, sketchOverlap, SKETCH_MAX_TABS, boundsScore, overlapBar, OVERLAP_STEPS, nextOverlapRetry, matchOrphans, reconcile, livePrints, windowFingerprint } from "../src/helpers/windows.ts";
import type { WindowStore, StoredPrint, WindowSketch, LooseMatch } from "../src/helpers/windows.ts";

const u = (name : string) => "https://" + name + ".example/";
const win = (id : number, names : string[], bounds? : number[]) => ({
	id, incognito: false, tabs: names.map((n) => ({ url: n.includes(":") ? n : u(n) })),
	...(bounds ? { left: bounds[0], top: bounds[1], width: bounds[2], height: bounds[3] } : {}),
}) as any;
const sketch = (names : string[], bounds? : number[]) => windowSketch(win(0, names, bounds));
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

describe("windowSketch and overlapScore", () => {
	test("new tab and blank pages are left out, the rest is sorted", () => {
		const s = sketch(["b", "chrome://newtab/", "a", "about:blank"]);
		assert.equal(s.t.length, 2);
		assert.deepEqual(s.t, s.t.slice().sort());
		assert.deepEqual(s.t, sketch(["a", "b"]).t);
	});
	test("the place and size are kept when the browser gives them", () => {
		assert.deepEqual(sketch(["a"], [10, 20, 800, 600]).b, [10, 20, 800, 600]);
		assert.equal(sketch(["a"]).b, undefined);
	});
	test("shared tabs over all tabs", () => {
		assert.equal(overlapScore(sketch(["a", "b"]).t, sketch(["a", "b"]).t), 1);
		assert.equal(overlapScore(sketch(["a", "b"]).t, sketch(["a", "b", "c"]).t), 2 / 3);
		assert.equal(overlapScore(sketch(["a", "b"]).t, sketch(["a", "c"]).t), 1 / 3);
		assert.equal(overlapScore(sketch(["a"]).t, sketch(["b"]).t), 0);
		assert.equal(overlapScore([], sketch(["a"]).t), 0);
	});
	test("a tab that is open twice counts twice", () => {
		assert.equal(overlapScore(sketch(["a", "a"]).t, sketch(["a"]).t), 1 / 2);
	});
	test("boundsScore: 1 in the same place, 0 far away or unknown", () => {
		assert.equal(boundsScore([0, 0, 800, 600], [4, 4, 800, 600]), 1);
		assert.equal(boundsScore([0, 0, 800, 600], [2000, 0, 800, 600]), 0);
		assert.equal(boundsScore(undefined, [0, 0, 800, 600]), 0);
		const near = boundsScore([0, 0, 800, 600], [200, 0, 800, 600]);
		assert.ok(near > 0 && near < 1);
	});
});

describe("sketchOverlap: windows with more tabs than a sketch keeps", () => {
	const many = (from : number, to : number) => Array.from({ length: to - from }, (_, i) => "site" + (from + i));
	const near = (got : number, want : number) => assert.ok(Math.abs(got - want) < 0.08, "got " + got + ", want about " + want);

	test("a sketch keeps the smallest hashes only, sorted, and how many tabs there were", () => {
		const s = sketch(many(0, 1000));
		assert.equal(s.t.length, SKETCH_MAX_TABS);
		assert.equal(s.n, 1000);
		assert.equal(sketch(many(0, 400)).n, undefined);
		assert.deepEqual(s.t, sketch(many(0, 1000).reverse()).t);
	});
	test("small windows: exactly overlapScore", () => {
		assert.equal(sketchOverlap(sketch(["a", "b"]), sketch(["a", "b", "c"])), 2 / 3);
	});
	test("the same 1000 tabs: 1", () => {
		assert.equal(sketchOverlap(sketch(many(0, 1000)), sketch(many(0, 1000))), 1);
	});
	test("1000 tabs, 100 of them replaced: about 900 of 1100", () => {
		near(sketchOverlap(sketch(many(0, 1000)), sketch(many(100, 1100))), 900 / 1100);
	});
	test("a window that kept 400 of 1000 tabs scores about 0.4, not a fraction of it", () => {
		const got = sketchOverlap(sketch(many(0, 1000)), sketch(many(0, 400)));
		near(got, 0.4);
		// compared like full lists the two samples share far less
		assert.ok(overlapScore(sketch(many(0, 1000)).t, sketch(many(0, 400)).t) < got - 0.1);
	});
	test("a window holding just the sampled tabs of a far larger one is no full match", () => {
		// the 400 tabs of the big window that its sketch happens to keep
		const big = many(0, 2000);
		const kept = new Set(sketch(big).t);
		const sampled = big.filter((n) => kept.has(sketch([n]).t[0]));
		assert.equal(sampled.length, SKETCH_MAX_TABS);
		// the two stored lists are identical, compared as lists it is a full match; it really is 400 of 2000
		assert.equal(overlapScore(sketch(big).t, sketch(sampled).t), 1);
		assert.equal(sketch(big).n, 2000);
		assert.equal(sketchOverlap(sketch(big), sketch(sampled)), 400 / 2000);
	});
	test("two different big windows: near 0", () => {
		near(sketchOverlap(sketch(many(0, 1000)), sketch(many(5000, 6000))), 0);
	});
	test("a small window against a big one that contains it: its small share", () => {
		near(sketchOverlap(sketch(many(0, 50)), sketch(many(0, 1000))), 0.05);
	});
});

describe("overlapBar", () => {
	test("strict at first, about half after three minutes", () => {
		assert.equal(overlapBar(0), 0.9);
		assert.equal(overlapBar(30 * 1000), 0.75);
		assert.equal(overlapBar(2 * MIN), 0.6);
		assert.equal(overlapBar(3 * MIN), 0.5);
		assert.equal(overlapBar(3 * DAY), 0.5);
	});
	test("OVERLAP_STEPS are exactly the moments the bar drops", () => {
		for (const at of OVERLAP_STEPS) assert.ok(overlapBar(at) < overlapBar(at - 1));
	});
});

describe("matchOrphans, loose pass", () => {
	const loose = (sketches : [number, WindowSketch][], bar = 0.5) : LooseMatch => ({ sketches: new Map(sketches), bar: () => bar });
	const prints = async (...ws : any[]) => Promise.all(ws.map(livePrints));

	test("a window with one tab more takes the name", async () => {
		const live = await prints(win(11, ["a", "b", "c"]));
		const stored = new Map<number, StoredPrint>([[-1, await windowFingerprint(win(0, ["a", "b"]))]]);
		assert.deepEqual([...matchOrphans(live, stored, new Set([-1]))], []);
		assert.deepEqual([...matchOrphans(live, stored, new Set([-1]), new Set(), loose([[-1, sketch(["a", "b"])]]))], [[-1, 11]]);
	});

	test("below the bar nothing is handed out", async () => {
		const live = await prints(win(11, ["a", "b", "c"]));
		const stored = new Map<number, StoredPrint>([[-1, "x"]]);
		assert.deepEqual([...matchOrphans(live, stored, new Set([-1]), new Set(), loose([[-1, sketch(["a", "b"])]], 0.75))], []);
	});

	test("the best pairs first: each window goes to the entry it fits best", async () => {
		// -1 comes first and would accept window 11 (3 of 6 tabs), but 12 fits it better (4 of 5),
		// and 11 fits -2 better (4 of 5) than 12 does
		const live = await prints(win(11, ["a", "b", "c", "x"]), win(12, ["a", "b", "c", "d"]));
		const stored = new Map<number, StoredPrint>([[-1, "x"], [-2, "y"]]);
		const l = loose([[-1, sketch(["a", "b", "c", "d", "e"])], [-2, sketch(["a", "b", "c", "x", "y"])]]);
		assert.deepEqual(Object.fromEntries(matchOrphans(live, stored, new Set([-1, -2]), new Set(), l)), { "-1": 12, "-2": 11 });
	});

	test("an exact fingerprint match is made first and is not disturbed", async () => {
		const exact = win(12, ["a", "b"]);
		const live = await prints(win(11, ["a", "b", "c"]), exact);
		const stored = new Map<number, StoredPrint>([[-1, await windowFingerprint(exact)]]);
		assert.deepEqual([...matchOrphans(live, stored, new Set([-1]), new Set(), loose([[-1, sketch(["a", "b"])]]))], [[-1, 12]]);
	});

	test("two windows that fit equally well: the one in the same place wins", async () => {
		const live = await prints(win(11, ["a", "b", "c"], [0, 0, 800, 600]), win(12, ["a", "b", "c"], [900, 100, 1000, 700]));
		const stored = new Map<number, StoredPrint>([[-1, "x"]]);
		assert.deepEqual([...matchOrphans(live, stored, new Set([-1]), new Set(), loose([[-1, sketch(["a", "b"], [900, 100, 1000, 700])]]))], [[-1, 12]]);
	});

	test("the same place is worth 5% of the tabs: it beats a window that shares a little more", async () => {
		// 12 shares 16 of 25 tabs (0.64) and stands somewhere else, 11 shares 15 of 25 (0.60) in the old place
		const base = Array.from({ length: 20 }, (_, i) => "t" + i);
		const live = await prints(
			win(11, [...base.slice(0, 15), "x1", "x2", "x3", "x4", "x5"], [900, 100, 1000, 700]),
			win(12, [...base.slice(0, 16), "y1", "y2", "y3", "y4", "y5"], [0, 0, 800, 600]));
		const stored = new Map<number, StoredPrint>([[-1, "x"]]);
		const entry = sketch(base, [900, 100, 1000, 700]);
		assert.equal(overlapScore(entry.t, live[0].sketch.t), 15 / 25);
		assert.equal(overlapScore(entry.t, live[1].sketch.t), 16 / 25);
		assert.deepEqual([...matchOrphans(live, stored, new Set([-1]), new Set(), loose([[-1, entry]]))], [[-1, 11]]);
	});

	test("the place does not beat a clearly better fit", async () => {
		const live = await prints(win(11, ["a", "b"], [900, 100, 1000, 700]), win(12, ["a", "b", "c", "d"], [0, 0, 800, 600]));
		const stored = new Map<number, StoredPrint>([[-1, "x"]]);
		assert.deepEqual([...matchOrphans(live, stored, new Set([-1]), new Set(), loose([[-1, sketch(["a", "b", "c", "d", "e"], [900, 100, 1000, 700])]]))], [[-1, 12]]);
	});

	test("with everything equal the creation order decides, as for exact twins", async () => {
		const live = await prints(win(12, ["a", "b", "c"]), win(11, ["a", "b", "c"]));
		const stored = new Map<number, StoredPrint>([[-2, "y"], [-1, "x"]]);
		const l = loose([[-1, sketch(["a", "b"])], [-2, sketch(["a", "b"])]]);
		assert.deepEqual(Object.fromEntries(matchOrphans(live, stored, new Set([-1, -2]), new Set(), l)), { "-1": 11, "-2": 12 });
	});

	test("an incognito window, a window still opening and a new tab window are never taken", async () => {
		const live = await prints({ ...win(11, ["a", "b"]), incognito: true }, win(12, ["chrome://newtab/"]), { id: 13, incognito: false, tabs: [{}] } as any);
		const stored = new Map<number, StoredPrint>([[-1, "x"]]);
		assert.deepEqual([...matchOrphans(live, stored, new Set([-1]), new Set([12]), loose([[-1, sketch(["a", "b"])]]))], []);
	});

	test("an entry without a sketch (stored before 7.1.0) only matches exactly", async () => {
		const live = await prints(win(11, ["a", "b", "c"]));
		const stored = new Map<number, StoredPrint>([[-1, "x"]]);
		assert.deepEqual([...matchOrphans(live, stored, new Set([-1]), new Set(), loose([]))], []);
	});
});

describe("reconcile: the waiting queue", () => {
	const START = 1_000_000;
	async function waiting(storedTabs : string[], liveTabs : string[]) {
		const store : WindowStore = {
			names: new Map([[-1, "Work"]]), colors: new Map(),
			hashes: new Map<number, StoredPrint>([[-1, await windowFingerprint(win(0, storedTabs))]]),
			orphaned: new Map(), sketches: new Map([[-1, sketch(storedTabs)]]),
		};
		return { store, live: [await livePrints(win(11, liveTabs))] };
	}

	test("one tab of ten changed: back at the first pass after the start", async () => {
		const tabs = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
		const { store, live } = await waiting(tabs, [...tabs.slice(0, 9), "new"]);
		// 9 shared of 11: below 0.9, so not at once
		reconcile(store, live, START + 1000, false, 7 * DAY, new Set(), new Map(), START);
		assert.deepEqual([...store.names], [[-1, "Work"]]);
		const { store: s2, live: l2 } = await waiting(tabs, [...tabs, "new"]);
		// 10 shared of 11
		const r = reconcile(s2, l2, START + 1000, false, 7 * DAY, new Set(), new Map(), START);
		assert.deepEqual([...s2.names], [[11, "Work"]]);
		assert.deepEqual(r.refresh, [11]);
		assert.equal(r.restartOrphans, false);
	});

	test("the bar drops while the name waits: two of three tabs are enough after a minute", async () => {
		const { store, live } = await waiting(["a", "b"], ["a", "b", "c"]);
		let r = reconcile(store, live, START + 1000, false, 7 * DAY, new Set(), new Map(), START);
		assert.deepEqual([...store.names], [[-1, "Work"]]);
		assert.equal(r.restartOrphans, true);
		r = reconcile(store, live, START + 30 * 1000, false, 7 * DAY, new Set(), new Map(), START);
		assert.deepEqual([...store.names], [[-1, "Work"]]);
		r = reconcile(store, live, START + 61 * 1000, false, 7 * DAY, new Set(), new Map(), START);
		assert.deepEqual([...store.names], [[11, "Work"]]);
		assert.equal(r.restartOrphans, false);
		// what the window looks like now is what is kept for the next restart
		assert.deepEqual(store.sketches.get(11), live[0].sketch);
		assert.equal(store.sketches.has(-1), false);
		assert.deepEqual([...store.orphaned], []);
	});

	test("half the tabs are enough after three minutes, less never is", async () => {
		const { store, live } = await waiting(["a", "b"], ["a", "b", "c", "d"]);
		// the first pass after the start is when the entry is seen without a window
		reconcile(store, live, START + 1000, false, 7 * DAY, new Set(), new Map(), START);
		reconcile(store, live, START + 2 * MIN, false, 7 * DAY, new Set(), new Map(), START);
		assert.deepEqual([...store.names], [[-1, "Work"]]);
		reconcile(store, live, START + 3 * MIN + 1000, false, 7 * DAY, new Set(), new Map(), START);
		assert.deepEqual([...store.names], [[11, "Work"]]);

		const far = await waiting(["a", "b"], ["a", "c", "d"]);
		reconcile(far.store, far.live, START + DAY, false, 7 * DAY, new Set(), new Map(), START);
		assert.deepEqual([...far.store.names], [[-1, "Work"]]);
	});

	test("an entry that already waited before the restart starts strict again at the browser start", async () => {
		const { store, live } = await waiting(["a", "b"], ["a", "b", "c", "d"]);
		store.orphaned.set(-1, START - 2 * DAY);
		reconcile(store, live, START + 1000, false, 7 * DAY, new Set(), new Map(), START);
		assert.deepEqual([...store.names], [[-1, "Work"]]);
	});

	test("a window closed and reopened later with other tabs: the bar goes by how long it was gone", async () => {
		const store : WindowStore = {
			names: new Map([[5, "Work"]]), colors: new Map(), hashes: new Map<number, StoredPrint>([[5, "x"]]),
			orphaned: new Map([[5, START]]), sketches: new Map([[5, sketch(["a", "b"])]]),
		};
		const live = [await livePrints(win(12, ["a", "b", "c", "d"]))];
		reconcile(store, live, START + 10 * MIN, false, 7 * DAY);
		assert.deepEqual([...store.names], [[12, "Work"]]);
	});

	test("a window that has a name is never given another one", async () => {
		const { store, live } = await waiting(["a", "b"], ["a", "b"]);
		store.hashes.set(-1, "other");
		store.names.set(11, "Mine");
		reconcile(store, live, START + DAY, false, 7 * DAY, new Set(), new Map(), START);
		assert.deepEqual([...store.names].sort((a, b) => a[0] - b[0]), [[-1, "Work"], [11, "Mine"]]);
	});

	test("a name that waited longer than the limit is dropped with its sketch", async () => {
		const { store } = await waiting(["a", "b"], ["z"]);
		store.orphaned.set(-1, START);
		const live = [await livePrints(win(11, ["z"]))];
		reconcile(store, live, START + 6 * DAY, true, 7 * DAY, new Set(), new Map(), START);
		assert.equal(store.names.has(-1), true);
		reconcile(store, live, START + 8 * DAY, true, 7 * DAY, new Set(), new Map(), START);
		assert.equal(store.names.size, 0);
		assert.equal(store.sketches.size, 0);
		assert.equal(store.hashes.size, 0);
	});

	test("a name goes to the big window it belongs to, not to a small one holding the tabs its sketch kept", async () => {
		const big = Array.from({ length: 1000 }, (_, i) => "site" + i);
		const kept = new Set(sketch(big).t);
		const sampled = big.filter((n) => kept.has(sketch([n]).t[0]));
		const store : WindowStore = { names: new Map([[-1, "Research"]]), colors: new Map(), hashes: new Map<number, StoredPrint>([[-1, "x"]]), orphaned: new Map(), sketches: new Map([[-1, sketch(big)]]) };
		// the small window has the lower id and comes first; the real one lost 30 tabs
		const live = [await livePrints(win(11, sampled)), await livePrints(win(12, big.slice(30)))];
		reconcile(store, live, START + 10 * MIN, false, 7 * DAY, new Set(), new Map(), START);
		assert.deepEqual([...store.names], [[12, "Research"]]);
	});

	test("a named window that was moved gets its new place stored, with no tab changed", async () => {
		const before = win(11, ["a", "b"], [0, 0, 800, 600]);
		const moved = win(11, ["a", "b"], [1200, 50, 800, 600]);
		const store : WindowStore = { names: new Map([[11, "Work"]]), colors: new Map(), hashes: new Map<number, StoredPrint>([[11, await windowFingerprint(before)]]), orphaned: new Map(), sketches: new Map([[11, windowSketch(before)]]) };
		assert.equal(reconcile(store, [await livePrints(before)], START, false, 7 * DAY).changed.size, 0);
		const r = reconcile(store, [await livePrints(moved)], START + 1000, false, 7 * DAY);
		assert.deepEqual(store.sketches.get(11).b, [1200, 50, 800, 600]);
		assert.deepEqual([...r.changed], ["sketches"]);
		// an unnamed window's place is nobody's business
		const plain = win(12, ["c"], [5, 5, 500, 500]);
		reconcile(store, [await livePrints(moved), await livePrints(plain)], START + 2000, false, 7 * DAY);
		assert.equal(store.sketches.has(12), false);
	});

	test("a named window the store has no sketch of gets one", async () => {
		const w = win(11, ["a", "b"], [1, 2, 300, 400]);
		const store : WindowStore = { names: new Map([[11, "Work"]]), colors: new Map(), hashes: new Map<number, StoredPrint>([[11, await windowFingerprint(w)]]), orphaned: new Map() };
		const r = reconcile(store, [await livePrints(w)], START, false, 7 * DAY);
		assert.deepEqual(store.sketches.get(11), windowSketch(w));
		assert.deepEqual([...r.changed], ["sketches"]);
	});
});

describe("reconcile: when to look again", () => {
	const START = 1_000_000;
	const named = (id : number, tabs : string[]) : WindowStore => ({
		names: new Map([[id, "Work"]]), colors: new Map(), hashes: new Map<number, StoredPrint>([[id, "x"]]),
		orphaned: new Map(), sketches: new Map([[id, sketch(tabs)]]),
	});

	test("after a restart the next look is due when the bar drops for the waiting name, counted like the bar", async () => {
		const store = named(-1, ["a", "b"]);
		const live = [await livePrints(win(11, ["a", "b", "c"]))];
		// the first pass comes 2.5 s after the start and is when the name is seen waiting
		let r = reconcile(store, live, START + 2500, false, 7 * DAY, new Set(), new Map(), START);
		assert.equal(r.retryIn, 20 * 1000 + 500);
		// each look it asks for runs at a lower bar, until the name is handed over
		let now = START + 2500;
		const bars : number[] = [];
		while (r.retryIn !== undefined) {
			now += r.retryIn;
			bars.push(overlapBar(now - store.orphaned.get(-1)));
			r = reconcile(store, live, now, false, 7 * DAY, new Set(), new Map(), START);
		}
		assert.deepEqual(bars, [0.75, 0.6]);
		assert.deepEqual([...store.names], [[11, "Work"]]);
	});

	test("a window closed in this session and back with other tabs is looked at again too", async () => {
		// no browser start in sight: a positive id, closed 5 s ago, 4 of 5 tabs the same
		const store = named(5, ["a", "b", "c", "d"]);
		store.orphaned.set(5, START);
		const live = [await livePrints(win(12, ["a", "b", "c", "d", "e"]))];
		let r = reconcile(store, live, START + 5000, false, 7 * DAY);
		assert.deepEqual([...store.names], [[5, "Work"]]);
		assert.equal(r.restartOrphans, false);
		assert.equal(r.retryIn, 15 * 1000 + 500);
		r = reconcile(store, live, START + 5000 + r.retryIn, false, 7 * DAY);
		assert.deepEqual([...store.names], [[12, "Work"]]);
		assert.equal(r.retryIn, undefined);
	});

	test("nothing to wait for: no waiting name, a name without a sketch, or the bar already at its lowest", async () => {
		const live = [await livePrints(win(11, ["z"]))];
		const none : WindowStore = { names: new Map(), colors: new Map(), hashes: new Map(), orphaned: new Map(), sketches: new Map() };
		assert.equal(reconcile(none, live, START, false, 7 * DAY).retryIn, undefined);
		const old = named(-1, ["a"]);
		old.sketches.clear();
		assert.equal(reconcile(old, live, START, false, 7 * DAY, new Set(), new Map(), START).retryIn, undefined);
		const late = named(5, ["a", "b"]);
		late.orphaned.set(5, START);
		assert.equal(reconcile(late, live, START + 10 * MIN, false, 7 * DAY).retryIn, undefined);
	});
});

describe("nextOverlapRetry", () => {
	test("just after each moment the bar drops, then nothing", () => {
		assert.equal(nextOverlapRetry(1000, 2000), 19 * 1000 + 500);
		assert.equal(nextOverlapRetry(1000, 1000 + 20 * 1000), 40 * 1000 + 500);
		assert.equal(nextOverlapRetry(1000, 1000 + 100 * 1000), 80 * 1000 + 500);
		assert.equal(nextOverlapRetry(1000, 1000 + 180 * 1000), undefined);
	});
	test("the pass it asks for runs at a lower bar", () => {
		const since = 5000;
		for (let now = since; ;) {
			const wait = nextOverlapRetry(since, now);
			if (wait === undefined) break;
			assert.ok(overlapBar(now + wait - since) < overlapBar(now - since));
			now += wait;
		}
	});
});
