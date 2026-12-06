import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { hashcode, windowFingerprint, livePrints, matchOrphans } from "../src/helpers/windows.ts";
import type { LivePrint, StoredPrint } from "../src/helpers/windows.ts";

// A window's identity across a browser restart: names and colors are stored
// by window id together with a fingerprint of the window's tabs, and after a
// restart (new ids) they go back to the live window with the same
// fingerprint, but only when that match is unique.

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

	test("a tab navigating away counts by its destination, not the page it is leaving", async () => {
		const navigating = { id: 1, tabs: [{ url: "https://a.example", pendingUrl: "https://b.example" }] } as any;
		assert.equal(await windowFingerprint(navigating), await windowFingerprint(win(1, "https://b.example")));
		assert.notEqual(await windowFingerprint(navigating), await windowFingerprint(win(1, "https://a.example")));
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

	test("two windows with the same urls: neither gets an entry, it is kept for later", async () => {
		const stored = new Map<number, StoredPrint>([[-1, await windowFingerprint(win(1, "chrome://newtab/"))]]);
		const restored = await live(win(11, "chrome://newtab/"), win(12, "chrome://newtab/"));
		assert.equal(matchOrphans(restored, stored, new Set([-1])).size, 0);
	});

	test("two stored entries with the same urls: no live window gets either", async () => {
		const print = await windowFingerprint(win(1, "chrome://newtab/"));
		const stored = new Map<number, StoredPrint>([[-1, print], [-2, print]]);
		const restored = await live(win(11, "chrome://newtab/"));
		assert.equal(matchOrphans(restored, stored, new Set([-1, -2])).size, 0);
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
		test("still come back after the restart when the match is unique", async () => {
			const work = win(1, "https://mail.example", "https://docs.example");
			const stored = new Map<number, StoredPrint>([[-1, hashcode(work)]]);
			const restored = await live(win(11, "https://docs.example", "https://mail.example"), win(12, "https://video.example"));
			assert.deepEqual([...matchOrphans(restored, stored, new Set([-1]))], [[-1, 11]]);
		});

		test("are not handed out when two live windows have that old hash", async () => {
			const stored = new Map<number, StoredPrint>([[-1, hashcode(win(1, "Aa"))]]);
			const restored = await live(win(11, "Aa"), win(12, "BB"));
			assert.equal(matchOrphans(restored, stored, new Set([-1])).size, 0);
		});

		test("are not handed out when two of them have the same old hash", async () => {
			const h = hashcode(win(1, "https://a.example"));
			const stored = new Map<number, StoredPrint>([[-1, h], [-2, h]]);
			const restored = await live(win(11, "https://a.example"));
			assert.equal(matchOrphans(restored, stored, new Set([-1, -2])).size, 0);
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
