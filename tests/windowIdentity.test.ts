import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { hashcode, windowFingerprint, livePrints, matchOrphans, forgetIds, reconcile, restoreAfterPass, restoreStartWindows, START_GRACE } from "../src/helpers/windows.ts";
import type { LivePrint, StoredPrint, WindowStore } from "../src/helpers/windows.ts";

// A window's identity across a browser restart: names and colors are stored
// by window id together with a fingerprint of the window's tabs, and after a
// restart (new ids) they go back to the live window with the same
// fingerprint; identical windows are paired in a fixed order.

const win = (id : number, ...urls : (string | undefined)[]) =>
	({ id, tabs: urls.map((url) => (url === undefined ? {} : { url })) }) as any;

describe("windowFingerprint", () => {
	test("the order of the tabs does not matter", async () => {
		assert.equal(
			await windowFingerprint(win(1, "https://a.example", "https://b.example")),
			await windowFingerprint(win(2, "https://b.example", "https://a.example")));
	});

	test("a tab without a url still counts: [a, no url] differs from [a]", async () => {
		assert.notEqual(
			await windowFingerprint(win(1, "https://a.example", undefined)),
			await windowFingerprint(win(1, "https://a.example")));
	});

	test("a tab that is still loading counts by the url it is going to", async () => {
		const loading = { id: 1, tabs: [{ pendingUrl: "https://a.example" }] } as any;
		assert.equal(await windowFingerprint(loading), await windowFingerprint(win(1, "https://a.example")));
	});

	test("a tab navigating away counts by its committed url, the page session restore brings back", async () => {
		const navigating = { id: 1, tabs: [{ url: "https://a.example", pendingUrl: "https://b.example" }] } as any;
		assert.equal(await windowFingerprint(navigating), await windowFingerprint(win(1, "https://a.example")));
	});

	test("urls that collide in the old 32-bit hash get different fingerprints", async () => {
		// "Aa" and "BB" have the same string hash, so the old hash could not tell these apart
		const a = win(1, "Aa");
		const b = win(2, "BB");
		assert.equal(hashcode(a), hashcode(b));
		assert.notEqual(await windowFingerprint(a), await windowFingerprint(b));
	});

	test("url boundaries matter: [ab, c] differs from [a, bc]", async () => {
		assert.notEqual(
			await windowFingerprint(win(1, "ab", "c")),
			await windowFingerprint(win(1, "a", "bc")));
	});

	test("it is a short string, not the url list (storage stays small)", async () => {
		const many = win(1, ...Array.from({ length: 500 }, (_, i) => "https://example.com/a/long/path/" + i));
		const print = await windowFingerprint(many);
		assert.equal(typeof print, "string");
		assert.ok(print.length < 60, print);
	});
});

// the live windows and the stored entries as cleanUp sees them after a
// restart: stored ids are negative (forgetWindowIds), live ones are new
async function live(...windows : any[]) : Promise<LivePrint[]> {
	return Promise.all(windows.map(livePrints));
}

describe("matchOrphans", () => {
	test("restart: each restored window gets its own entry back", async () => {
		const work = win(1, "https://mail.example", "https://docs.example");
		const play = win(2, "https://video.example");
		const stored = new Map<number, StoredPrint>([
			[-1, await windowFingerprint(work)],
			[-2, await windowFingerprint(play)],
		]);
		const restored = await live(win(11, "https://docs.example", "https://mail.example"), win(12, "https://video.example"));
		const pairs = matchOrphans(restored, stored, new Set([-1, -2]));
		assert.deepEqual([...pairs].sort(), [[-2, 12], [-1, 11]].sort());
	});

	test("two identical windows both get their entries back, in creation order", async () => {
		const print = await windowFingerprint(win(1, "https://mail.example"));
		const stored = new Map<number, StoredPrint>([[-2, print], [-1, print]]);
		const restored = await live(win(12, "https://mail.example"), win(11, "https://mail.example"));
		assert.deepEqual([...matchOrphans(restored, stored, new Set([-2, -1]))].sort(), [[-1, 11], [-2, 12]].sort());
	});

	test("two windows with the same urls: the first one created takes the entry", async () => {
		const stored = new Map<number, StoredPrint>([[-1, await windowFingerprint(win(1, "https://mail.example"))]]);
		const restored = await live(win(12, "https://mail.example"), win(11, "https://mail.example"));
		assert.deepEqual([...matchOrphans(restored, stored, new Set([-1]))], [[-1, 11]]);
	});

	test("two stored entries with the same urls, one window: it takes one, the other waits", async () => {
		const print = await windowFingerprint(win(1, "https://mail.example"));
		const stored = new Map<number, StoredPrint>([[-2, print], [-1, print]]);
		const restored = await live(win(11, "https://mail.example"));
		assert.deepEqual([...matchOrphans(restored, stored, new Set([-1, -2]))], [[-1, 11]]);
	});

	test("restored blank windows (only a new tab page) get their entries back", async () => {
		const print = await windowFingerprint(win(1, "chrome://newtab/"));
		const stored = new Map<number, StoredPrint>([[-1, print], [-2, print]]);
		const restored = await live(win(11, "chrome://newtab/"), win(12, "chrome://newtab/"));
		assert.equal(matchOrphans(restored, stored, new Set([-1, -2]), new Set([11, 12])).size, 2);
	});

	test("a new blank window (Ctrl+N) does not take the name of a blank window closed this session", async () => {
		// closed this session: still its positive id, it did not go through a restart
		const stored = new Map<number, StoredPrint>([[5, await windowFingerprint(win(5, "chrome://newtab/"))]]);
		const opened = await live(win(6, "chrome://newtab/"));
		assert.equal(matchOrphans(opened, stored, new Set([5])).size, 0);
	});

	test("a window closed this session and reopened from history gets its entry back", async () => {
		const stored = new Map<number, StoredPrint>([[5, await windowFingerprint(win(5, "https://mail.example"))]]);
		const reopened = await live(win(9, "https://mail.example"));
		assert.deepEqual([...matchOrphans(reopened, stored, new Set([5]))], [[5, 9]]);
	});

	test("an incognito window never takes an entry", async () => {
		const stored = new Map<number, StoredPrint>([[-1, await windowFingerprint(win(1, "https://mail.example"))]]);
		const incognito = { ...win(11, "https://mail.example"), incognito: true };
		assert.equal(matchOrphans(await live(incognito), stored, new Set([-1])).size, 0);
	});

	test("a window with a tab more (one without a url) does not take the entry", async () => {
		const stored = new Map<number, StoredPrint>([[-1, await windowFingerprint(win(1, "https://a.example"))]]);
		const restored = await live(win(11, "https://a.example", undefined));
		assert.equal(matchOrphans(restored, stored, new Set([-1])).size, 0);
	});

	test("a window without any url (e.g. the pop-out window while it opens) never takes an entry", async () => {
		const stored = new Map<number, StoredPrint>([
			[-1, await windowFingerprint(win(1, undefined))],
			[-2, hashcode(win(2))],
		]);
		const restored = await live(win(11, undefined));
		assert.equal(matchOrphans(restored, stored, new Set([-1, -2])).size, 0);
	});

	test("old-hash collision: unrelated urls no longer take the entry", async () => {
		// stored with the new fingerprint for "Aa"; the live "BB" window has the same old hash
		const stored = new Map<number, StoredPrint>([[-1, await windowFingerprint(win(1, "Aa"))]]);
		const restored = await live(win(11, "BB"));
		assert.equal(matchOrphans(restored, stored, new Set([-1])).size, 0);
	});

	test("only entries that lost their window are handed out", async () => {
		const stored = new Map<number, StoredPrint>([[-1, await windowFingerprint(win(1, "https://a.example"))]]);
		const restored = await live(win(11, "https://a.example"));
		assert.equal(matchOrphans(restored, stored, new Set()).size, 0);
	});

	describe("entries stored by an older version (32-bit hash)", () => {
		test("still come back after the restart", async () => {
			const work = win(1, "https://mail.example", "https://docs.example");
			const stored = new Map<number, StoredPrint>([[-1, hashcode(work)]]);
			const restored = await live(win(11, "https://docs.example", "https://mail.example"), win(12, "https://video.example"));
			assert.deepEqual([...matchOrphans(restored, stored, new Set([-1]))], [[-1, 11]]);
		});

		test("two of them with the same old hash and two such windows: paired in creation order", async () => {
			const h = hashcode(win(1, "https://a.example"));
			const stored = new Map<number, StoredPrint>([[-1, h], [-2, h]]);
			const restored = await live(win(12, "https://a.example"), win(11, "https://a.example"));
			assert.deepEqual([...matchOrphans(restored, stored, new Set([-1, -2]))].sort(), [[-1, 11], [-2, 12]].sort());
		});

		test("a window that took a new-style entry does not block an old entry from its twin", async () => {
			const a = win(1, "https://a.example");
			const stored = new Map<number, StoredPrint>([[-1, await windowFingerprint(a)], [-2, hashcode(a)]]);
			const restored = await live(win(11, "https://a.example"), win(12, "https://a.example"));
			assert.deepEqual([...matchOrphans(restored, stored, new Set([-1, -2]))].sort(), [[-1, 11], [-2, 12]].sort());
		});

		test("a window that took a new-style entry does not also take an old one", async () => {
			const a = win(1, "https://a.example");
			const stored = new Map<number, StoredPrint>([[-1, await windowFingerprint(a)], [-2, hashcode(a)]]);
			const restored = await live(win(11, "https://a.example"));
			assert.deepEqual([...matchOrphans(restored, stored, new Set([-1, -2]))], [[-1, 11]]);
		});

		test("mixed: old and new entries come back to their own windows", async () => {
			const stored = new Map<number, StoredPrint>([
				[-1, hashcode(win(1, "https://old.example"))],
				[-2, await windowFingerprint(win(2, "https://new.example"))],
			]);
			const restored = await live(win(11, "https://new.example"), win(12, "https://old.example"));
			assert.deepEqual([...matchOrphans(restored, stored, new Set([-1, -2]))].sort(), [[-1, 12], [-2, 11]].sort());
		});
	});
});

describe("forgetIds (browser start)", () => {
	test("every entry moves to the negative of its id", () => {
		const [names] = forgetIds([new Map([[3, "Work"], [7, "Play"]])]);
		assert.deepEqual([...names].sort(), [[-3, "Work"], [-7, "Play"]].sort());
	});

	test("an entry still waiting from the last restart is not overwritten by a window that got its old id", () => {
		// "Old" never came back after the last restart (-5); this session a new window got id 5 and was named
		const [names, colors, hashes] = forgetIds([
			new Map<number, unknown>([[5, "New"], [-5, "Old"]]),
			new Map<number, unknown>([[5, "blue"], [-5, "red"]]),
			new Map<number, unknown>([[5, "2:1:new"], [-5, "2:1:old"]]),
		]);
		assert.equal(names.get(-5), "New");
		assert.equal(colors.get(-5), "blue");
		assert.equal(hashes.get(-5), "2:1:new");
		const oldId = [...names].find(([, v]) => v === "Old")[0];
		assert.ok(oldId < 0 && oldId !== -5, String(oldId));
		assert.equal(colors.get(oldId), "red");
		assert.equal(hashes.get(oldId), "2:1:old");
	});

	test("the order the storage returns the keys in does not matter", () => {
		const [a] = forgetIds([new Map<number, unknown>([[5, "New"], [-5, "Old"]])]);
		const [b] = forgetIds([new Map<number, unknown>([[-5, "Old"], [5, "New"]])]);
		assert.equal(a.get(-5), "New");
		assert.equal(b.get(-5), "New");
		assert.equal(a.size, 2);
		assert.equal(b.size, 2);
	});
});

describe("reconcile (one cleanUp pass)", () => {
	const DAY = 24 * 60 * 60 * 1000;
	const store = (s : Partial<WindowStore>) : WindowStore =>
		({ names: new Map(), colors: new Map(), hashes: new Map(), orphaned: new Map(), ...s });

	test("restart: name, color and fingerprint move to the restored window", async () => {
		const work = win(11, "https://mail.example");
		const s = store({
			names: new Map([[-1, "Work"]]),
			colors: new Map([[-1, "blue"]]),
			hashes: new Map<number, StoredPrint>([[-1, await windowFingerprint(work)]]),
		});
		const r = reconcile(s, await live(work), 1000, false, DAY);
		assert.deepEqual([...s.names], [[11, "Work"]]);
		assert.deepEqual([...s.colors], [[11, "blue"]]);
		assert.deepEqual([...s.hashes], [[11, await windowFingerprint(work)]]);
		assert.deepEqual(r.refresh, [11]);
		assert.equal(r.restartOrphans, false);
		// the sketch (what the window looks like, for the loose match) moves along
		assert.deepEqual([...r.changed].sort(), ["colors", "hashes", "names", "sketches"]);
		assert.deepEqual([...s.sketches.keys()], [11]);
	});

	test("a window that has a name keeps it and does not adopt a stale one", async () => {
		const w = win(11, "https://mail.example");
		const s = store({
			names: new Map([[11, "Mine"], [-1, "Stale"]]),
			hashes: new Map<number, StoredPrint>([[11, await windowFingerprint(w)], [-1, await windowFingerprint(w)]]),
		});
		reconcile(s, await live(w), 1000, false, DAY);
		assert.equal(s.names.get(11), "Mine");
		assert.equal(s.names.get(-1), "Stale");
	});

	test("an unmatched entry is stamped, kept for a day, then dropped with its hash", async () => {
		const s = store({ names: new Map([[-1, "Gone"]]), hashes: new Map<number, StoredPrint>([[-1, "2:1:x"]]) });
		const r1 = reconcile(s, [], 1000, true, DAY);
		assert.equal(s.orphaned.get(-1), 1000);
		assert.equal(r1.restartOrphans, true);
		reconcile(s, [], 1000 + DAY - 1, true, DAY);
		assert.equal(s.names.get(-1), "Gone");
		const r3 = reconcile(s, [], 1000 + DAY, true, DAY);
		assert.equal(s.names.size, 0);
		assert.equal(s.hashes.size, 0);
		assert.equal(s.orphaned.size, 0);
		assert.equal(r3.restartOrphans, false);
	});

	test("without removeOld nothing is dropped, however old", async () => {
		const s = store({ names: new Map([[-1, "Gone"]]), orphaned: new Map([[-1, 0]]) });
		reconcile(s, [], 10 * DAY, false, DAY);
		assert.equal(s.names.get(-1), "Gone");
	});

	test("an entry that gets its window back loses its orphan stamp", async () => {
		const w = win(11, "https://mail.example");
		const s = store({
			names: new Map([[-1, "Work"]]),
			hashes: new Map<number, StoredPrint>([[-1, await windowFingerprint(w)]]),
			orphaned: new Map([[-1, 500]]),
		});
		reconcile(s, await live(w), 1000, true, DAY);
		assert.equal(s.orphaned.size, 0);
		assert.equal(s.names.get(11), "Work");
	});

	test("a live window still carrying the old 32-bit hash is upgraded to its fingerprint", async () => {
		const w = win(11, "https://mail.example");
		const s = store({ names: new Map([[11, "Work"]]), hashes: new Map<number, StoredPrint>([[11, hashcode(w)]]) });
		const r = reconcile(s, await live(w), 1000, false, DAY);
		assert.equal(s.hashes.get(11), await windowFingerprint(w));
		assert.ok(r.changed.has("hashes"));
	});

	test("a pass with nothing to do changes nothing", async () => {
		const w = win(11, "https://mail.example");
		const s = store({ names: new Map([[11, "Work"]]), hashes: new Map<number, StoredPrint>([[11, await windowFingerprint(w)]]) });
		// a store from before 7.1.0 has no sketch of the window yet: the first pass adds it, nothing else
		assert.deepEqual([...reconcile(s, await live(w), 1000, true, DAY).changed], ["sketches"]);
		assert.equal(reconcile(s, await live(w), 2000, true, DAY).changed.size, 0);
	});
});

describe("browser start and later passes", () => {
	const DAY = 24 * 60 * 60 * 1000;
	const store = (s : Partial<WindowStore>) : WindowStore =>
		({ names: new Map(), colors: new Map(), hashes: new Map(), orphaned: new Map(), ...s });

	test("a restored blank window (there at the first pass after the start) gets its name back", async () => {
		const s = store({
			names: new Map([[-1, "Blank"]]),
			hashes: new Map<number, StoredPrint>([[-1, await windowFingerprint(win(1, "chrome://newtab/"))]]),
		});
		reconcile(s, await live(win(60, "chrome://newtab/")), 1000, false, DAY, new Set([60]));
		assert.equal(s.names.get(60), "Blank");
	});

	test("a blank window opened after the first pass (Ctrl+N) does not take a restart entry", async () => {
		const s = store({
			names: new Map([[-1, "Blank"]]),
			hashes: new Map<number, StoredPrint>([[-1, await windowFingerprint(win(1, "chrome://newtab/"))]]),
		});
		// the windows of the first pass were 50 and 51 (restored, not blank); 60 and 61 came later
		reconcile(s, await live(win(60, "chrome://newtab/"), win(61, "chrome://newtab/")), 1000, false, DAY, new Set([50, 51]));
		assert.equal(s.names.get(60), undefined);
		assert.equal(s.names.get(61), undefined);
		assert.equal(s.names.get(-1), "Blank");
	});

	test("a blank window never takes an entry of a window closed this session, start window or not", async () => {
		const s = store({
			names: new Map([[5, "Closed"]]),
			hashes: new Map<number, StoredPrint>([[5, await windowFingerprint(win(5, "chrome://newtab/"))]]),
		});
		reconcile(s, await live(win(60, "chrome://newtab/")), 1000, false, DAY, new Set([60]));
		assert.equal(s.names.get(60), undefined);
	});

	test("a restart entry still finds a window reopened from history after the start", async () => {
		const s = store({
			names: new Map([[-1, "Work"]]),
			hashes: new Map<number, StoredPrint>([[-1, await windowFingerprint(win(1, "https://mail.example"))]]),
		});
		reconcile(s, await live(win(70, "https://mail.example")), 1000, false, DAY, new Set());
		assert.equal(s.names.get(70), "Work");
	});

	test("a window that is back is matched before entries are aged in the same pass", async () => {
		const w = win(20, "https://mail.example");
		const s = store({
			names: new Map([[-1, "Work"]]),
			hashes: new Map<number, StoredPrint>([[-1, await windowFingerprint(w)]]),
			orphaned: new Map([[-1, 0]]),
		});
		reconcile(s, await live(w), 25 * 60 * 60 * 1000, true, DAY, new Set([20]));
		assert.equal(s.names.get(20), "Work");
	});

	describe("a named and an unnamed window with the same tabs, both back", () => {
		// only named or colored windows are stored, so nothing tells the twins
		// apart: the entry goes to the one the restore created first (lower id)
		test("the named one restored first keeps its name", async () => {
			const s = store({
				names: new Map([[-1, "Named"]]),
				hashes: new Map<number, StoredPrint>([[-1, await windowFingerprint(win(1, "https://a.example"))]]),
			});
			reconcile(s, await live(win(40, "https://a.example"), win(41, "https://a.example")), 1000, false, DAY, new Set([40, 41]));
			assert.equal(s.names.get(40), "Named");
			assert.equal(s.names.get(41), undefined);
		});

		test("known limit: when the unnamed one has the lower id it gets the name", async () => {
			const s = store({
				names: new Map([[-2, "Named"]]),
				hashes: new Map<number, StoredPrint>([[-2, await windowFingerprint(win(2, "https://a.example"))]]),
			});
			// the named window was the second one last session; this time the unnamed twin came back first
			reconcile(s, await live(win(40, "https://a.example"), win(41, "https://a.example")), 1000, false, DAY, new Set([40, 41]));
			assert.equal(s.names.get(40), "Named");
		});
	});
});

describe("forgetIds: the fresh id for a waiting entry", () => {
	test("stays clear of every negative id already in use", () => {
		const [names] = forgetIds([new Map<number, unknown>([[5, "New"], [-5, "Old"], [-100, "Older"]])]);
		assert.equal(names.get(-5), "New");
		assert.equal(names.get(-100), "Older");
		const oldId = [...names].find(([, v]) => v === "Old")[0];
		assert.ok(oldId < -100, String(oldId));
		assert.equal(names.size, 3);
	});
});

describe("start windows (blank windows that may take a restart entry)", () => {
	const start = 1_000_000;
	const fresh = { start, until: start + 120_000, startWindows: [] as number[] };

	test("a window that arrives 2 s after the first pass still counts as restored", () => {
		let s = restoreAfterPass(fresh, start + 100, [1]);
		s = restoreAfterPass(s, start + 2_000, [1, 2]);
		assert.deepEqual([...restoreStartWindows(s, start + 2_000)].sort(), [1, 2]);
	});

	test("a window first seen after the grace time is a new window, not a restored one", () => {
		let s = restoreAfterPass(fresh, start + 100, [1]);
		s = restoreAfterPass(s, start + START_GRACE + 1, [1, 3]);
		assert.deepEqual([...restoreStartWindows(s, start + START_GRACE + 1)], [1]);
	});

	test("once the restore window is over no window may take a blank restart entry", () => {
		const s = restoreAfterPass(fresh, start + 100, [1]);
		assert.equal(restoreStartWindows(s, start + 120_000).size, 0);
	});

	test("no restore state (no browser start seen): no start windows", () => {
		assert.equal(restoreStartWindows(undefined, start).size, 0);
		assert.equal(restoreAfterPass(undefined, start, [1]), undefined);
	});
});
