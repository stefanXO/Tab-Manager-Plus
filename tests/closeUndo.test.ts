"use strict";

// Unit tests for the Undo of closing open tabs and windows
// (src/helpers/closeUndo.ts): what a close notes, the records the worker
// keeps, the browser's recently closed list, and how tabs come back.
// Run with: npm test  (== node --test tests/)

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { closeStep, closedText, plainChrome, notReopenedText, closeAndNote, Queue, CloseRecords, liveRecords, matchRecent, undoClose, startUndo, newReopened, reopenedToStore, reopenedFromStore, KEEP_MS, REMOVE_WAIT_MS, PRUNE_MS, WATCH_MS } from "../src/helpers/closeUndo.ts";
import type { CloseStep, OpenWindow, Recent, UndoBrowser } from "../src/helpers/closeUndo.ts";
import type { TabGroup } from "../src/helpers/tabGroups.ts";

const NOW = 1_900_000_000_000;

// window 1: a b c d e (c active, a pinned), window 2: x y (maximized), window 3 (private): p
const windows = () : OpenWindow[] => [
	{ id: 1, left: 10, top: 20, width: 800, height: 600, state: "normal", tabs: ["a", "b", "c", "d", "e"].map((u, index) => ({ id: 10 + index, url: "https://" + u + ".test/", windowId: 1, index, pinned: index === 0, active: index === 2 })) },
	{ id: 2, left: 100, top: 0, width: 1000, height: 700, state: "maximized", tabs: ["x", "y"].map((u, index) => ({ id: 20 + index, url: "https://" + u + ".test/", windowId: 2, index, active: index === 1 })) },
	{ id: 3, incognito: true, tabs: [{ id: 30, url: "https://p.test/", windowId: 3, index: 0, active: true, incognito: true }] },
];
const tabsOf = (ws : OpenWindow[], ids : number[]) => ws.flatMap((w) => w.tabs || []).filter((t) => ids.includes(t.id!));
const step = (ids : number[], at = NOW, ws = windows()) => closeStep(tabsOf(ws, ids), ws, at)!;
// window 1 after tab `id` closed (the places close up)
const without = (id : number) : OpenWindow[] => windows().map((w) => ({ ...w, tabs: (w.tabs || []).filter((t) => t.id !== id).map((t, index) => ({ ...t, index })) }));
const urlOf = (c : unknown[]) => (c[1] as { url? : string }).url;

describe("what a close notes", () => {
	test("each tab with its address, window, place, pin and whether it was active; a window whose tabs all go, whole", () => {
		const s = step([20, 21, 12]);
		assert.deepEqual(s.tabs.find((t) => t.url === "https://c.test/"), { id: 12, url: "https://c.test/", windowId: 1, index: 2, pinned: false, active: true, incognito: false });
		assert.deepEqual(s.windows, [{ id: 2, incognito: false, left: 100, top: 0, width: 1000, height: 700, state: "maximized" }]);
	});

	test("a tab that is loading: the address it is going to; its container and group; a popup window's type", () => {
		const s = closeStep([{ id: 5, windowId: 9, index: 0, url: "https://old.test/", pendingUrl: "https://new.test/", cookieStoreId: "firefox-container-1", groupId: 4 }], [{ id: 9, type: "popup", tabs: [{ id: 5, index: 0 }] }], NOW)!;
		assert.equal(s.tabs[0].url, "https://new.test/");
		assert.equal(s.tabs[0].cookieStoreId, "firefox-container-1");
		assert.equal(s.tabs[0].groupId, 4);
		assert.equal(s.windows[0].type, "popup");
	});

	test("nothing to note, or a tab twice", () => {
		assert.equal(closeStep([], windows(), NOW), null);
		const [t] = tabsOf(windows(), [11]);
		assert.equal(closeStep([t, t], windows(), NOW)!.tabs.length, 1);
	});

	test("the notice's text", () => {
		assert.equal(closedText({ steps: [step([11])] }), "Closed 1 tab");
		assert.equal(closedText({ steps: [step([20, 21])] }), "Closed a window with 2 tabs");
		assert.equal(closedText({ steps: [step([20, 21, 11])] }), "Closed 3 tabs");
		assert.equal(closedText({ steps: [step([11]), step([20, 21])] }), "Closed 3 tabs");
		assert.equal(notReopenedText(3, 0), "");
		assert.equal(notReopenedText(3, 1), "1 tab could not be opened again");
		assert.equal(notReopenedText(1, 1), "Could not open the tab again");
	});
});

// a fake browser for closing: `stay` are tabs whose page says "Stay"
function closer(stay : number[] = []) {
	let ws = windows();
	const calls : unknown[][] = [];
	return {
		calls,
		api: {
			windows: async () => ws,
			tabIds: async (id : number) => (ws.find((w) => w.id === id)?.tabs || []).map((t) => t.id!),
			removeWindow: async (id : number) => {
				calls.push(["removeWindow", id]);
				if ((ws.find((w) => w.id === id)?.tabs || []).some((t) => stay.includes(t.id!))) throw new Error("stayed");
				ws = ws.filter((w) => w.id !== id);
			},
			removeTab: async (id : number) => {
				calls.push(["removeTab", id]);
				if (stay.includes(id)) throw new Error("stayed");
				ws = ws.map((w) => ({ ...w, tabs: (w.tabs || []).filter((t) => t.id !== id) }));
			},
		},
	};
}

describe("closing (the worker)", () => {
	test("a window whose tabs all go closes as a window, the rest tab by tab", async () => {
		const { api, calls } = closer();
		const s = await closeAndNote([20, 11, 21, 13], undefined, api, NOW, async () => {});
		assert.deepEqual(calls, [["removeWindow", 2], ["removeTab", 11], ["removeTab", 13]]);
		assert.equal(s!.tabs.length, 4);
	});

	test("a selection that is a whole window, but a tab came into it since: the selected tabs one by one, the new tab stays, the note says tabs", async () => {
		const { api, calls } = closer();
		api.tabIds = async (id : number) => id === 2 ? [20, 21, 99] : [];
		let kept : CloseStep | undefined;
		await closeAndNote([20, 21], undefined, api, NOW, async (s) => { kept = s; });
		assert.deepEqual(calls, [["removeTab", 20], ["removeTab", 21]]);
		assert.equal(closedText({ steps: [kept!] }), "Closed 2 tabs");
		// the close button too: the tab that came in is not in the Undo, so it stays
		const button = closer();
		button.api.tabIds = async () => [20, 21, 99];
		await closeAndNote([], 2, button.api, NOW, async () => {});
		assert.deepEqual(button.calls, [["removeTab", 20], ["removeTab", 21]]);
		// a tab that comes while the note is kept: still tab by tab
		const late = closer();
		let kept2 = false;
		late.api.tabIds = async () => kept2 ? [20, 21, 99] : [20, 21];
		await closeAndNote([], 2, late.api, NOW, async () => { kept2 = true; });
		assert.deepEqual(late.calls, [["removeTab", 20], ["removeTab", 21]]);
	});

	test("a window's close button: the window with all its tabs", async () => {
		const { api, calls } = closer();
		const s = await closeAndNote([], 2, api, NOW, async () => {});
		assert.deepEqual(calls, [["removeWindow", 2]]);
		assert.equal(closedText({ steps: [s!] }), "Closed a window with 2 tabs");
	});

	test("Firefox: all tabs of a window closed one by one (the window stays if the user set it so); its close button closes the window", async () => {
		const { api, calls } = closer();
		const s = await closeAndNote([20, 21], undefined, { ...api, firefox: true, oneByOne: true }, NOW, async () => {});
		assert.deepEqual(calls, [["removeTab", 20], ["removeTab", 21]]);
		assert.deepEqual(s!.windows.map((w) => [w.id, w.byTabs]), [[2, true]]);
		assert.equal(closedText({ steps: [s!] }), "Closed 2 tabs");
		const button = closer();
		const b = await closeAndNote([], 2, { ...button.api, firefox: true, oneByOne: true }, NOW, async () => {});
		assert.deepEqual(button.calls, [["removeWindow", 2]]);
		assert.equal(closedText({ steps: [b!] }), "Closed a window with 2 tabs");
	});

	test("Edge, Opera and others close selected tabs one by one; Chrome and Chromium a whole window as one", () => {
		const names = (...brand : string[]) => plainChrome(brand.map((b) => ({ brand: b })));
		assert.equal(names("Google Chrome", "Not A(Brand", "Chromium"), true);
		assert.equal(names("/Not)A;Brand", "Chromium"), true);
		for (const other of ["Microsoft Edge", "Opera", "Brave", "Vivaldi"]) assert.equal(names(other, "Not/A)Brand", "Chromium"), false, other);
		assert.equal(plainChrome(undefined), false);
		assert.equal(names(), false);
	});

	test("Firefox: the last tab that is not hidden takes the hidden ones along: they are noted, not removed", async () => {
		const { api, calls } = closer();
		const ws = windows();
		ws[1].tabs![0].hidden = true;
		const s = await closeAndNote([21], undefined, { ...api, firefox: true, oneByOne: true, windows: async () => ws }, NOW, async () => {});
		assert.deepEqual(calls, [["removeTab", 21]]);
		assert.deepEqual([s!.tabs.map((t) => t.id), s!.windows.length], [[20, 21], 1]);
	});

	test("Firefox View (a hidden tab Firefox makes) is in no note; closed alone, it closes", async () => {
		const view = { id: 29, url: "about:firefoxview", windowId: 2, index: 2, hidden: true };
		const withView = () => { const ws = windows(); ws[1].tabs!.push(view); return ws; };
		for (const [ids, windowId] of [[[20, 21], undefined], [[], 2]] as const) {
			const { api, calls } = closer();
			const s = await closeAndNote(ids, windowId, { ...api, firefox: true, oneByOne: true, windows: async () => withView(), tabIds: async () => [20, 21, 29] }, NOW, async () => {});
			assert.deepEqual([s!.tabs.map((t) => t.id), s!.windows.length, s!.orders], [[20, 21], 1, [[20, 21]]]);
			assert.deepEqual(calls, windowId ? [["removeWindow", 2]] : [["removeTab", 20], ["removeTab", 21]]);
		}
		const alone = closer();
		assert.equal(await closeAndNote([29], undefined, { ...alone.api, firefox: true, oneByOne: true, windows: async () => withView() }, NOW, async () => {}), null);
		assert.deepEqual(alone.calls, [["removeTab", 29]]);
	});

	// R5
	test("a close whose note cannot be kept still closes (no Undo for it)", async () => {
		const { api, calls } = closer();
		const s = await closeAndNote([11], undefined, api, NOW, async () => { throw new Error("quota"); });
		assert.equal(s!.tabs.length, 1);
		assert.deepEqual(calls, [["removeTab", 11]]);
	});

	// R2
	test("a remove that never settles holds the close up only so long", async () => {
		const api = { windows: async () => windows(), tabIds: async () => [], removeWindow: () => new Promise<never>(() => {}), removeTab: () => new Promise<never>(() => {}) };
		const t0 = Date.now();
		let ended = 0;
		const closed = async () => { ended++; };
		assert.ok(await closeAndNote([11], undefined, { ...api, closed }, NOW, async () => {}));
		assert.ok(Date.now() - t0 < REMOVE_WAIT_MS + 1000);
		// its end is told only when every remove came back
		assert.equal(ended, 0);
		await closeAndNote([11, 20, 21], undefined, { ...closer().api, closed }, NOW, async () => {});
		assert.equal(ended, 1);
	});

	test("the queue: a job that never ends holds the next one up only so long", async () => {
		const q = new Queue(20);
		void q.run(() => new Promise<never>(() => {}));
		assert.equal(await q.run(async () => "next"), "next");
	});

	test("the queue: an Undo waits for the close under way", async () => {
		const q = new Queue();
		const seen : string[] = [];
		let let_go = () => {};
		const close = q.run(() => new Promise<void>((r) => { let_go = () => { seen.push("closed"); r(); }; }));
		const undo = q.run(async () => { seen.push("undo"); });
		await new Promise((r) => setTimeout(r, 5));
		assert.deepEqual(seen, []);
		let_go();
		await Promise.all([close, undo]);
		assert.deepEqual(seen, ["closed", "undo"]);
	});
});

describe("the records", () => {
	const store = () => {
		let value : unknown;
		let now = NOW;
		const records = new CloseRecords({ get: async () => value, set: async (v) => { value = v; } }, () => now);
		return { records, later: (ms : number) => { now += ms; }, value: () => value };
	};

	test("each close is a record of its own (two closes one after the other: two Undos, the last one first); taken once, it is gone", async () => {
		const { records } = store();
		const r = await records.add(step([11]));
		const next = await records.add(step([13]));
		assert.notEqual(next.id, r.id);
		assert.deepEqual((await records.take(next.id) as { steps : CloseStep[] }).steps[0].tabs.map((t) => t.id), [13]);
		assert.deepEqual((await records.live()).map((x) => x.id), [r.id]);
		// B5: offered again by no page; a second Undo of it is told apart
		assert.equal(await records.take(next.id), "taken");
	});

	test("a second Undo of a record is told apart also after the worker started again; what is kept of it has no address", async () => {
		let value : unknown;
		const storage = { get: async () => value, set: async (v : unknown) => { value = v; } };
		const r = await new CloseRecords(storage, () => NOW).add(step([11]));
		await new CloseRecords(storage, () => NOW).take(r.id);
		assert.equal(await new CloseRecords(storage, () => NOW + 1000).take(r.id), "taken");
		assert.equal(JSON.stringify(value).includes("test/"), false);
		// a new worker's ids do not repeat a taken one
		assert.ok((await new CloseRecords(storage, () => NOW - 5000).add(step([12]))).id > r.id);
		// the taken mark goes after ten minutes too
		assert.equal(await new CloseRecords(storage, () => NOW + PRUNE_MS + 1).take(r.id), undefined);
	});

	test("a record whose note a page showed is marked so", async () => {
		const { records } = store();
		const r = await records.add(step([11]));
		await records.markShown(r.id);
		assert.equal((await records.live())[0].shown, true);
	});

	test("the prune alarm: a record goes ten minutes after its close; the alarm is for the oldest", async () => {
		const { records, later, value } = store();
		await records.add(step([11]));
		assert.equal(await records.next(), NOW + PRUNE_MS);
		later(9 * 60000);
		const other = await records.add({ ...step([14]), at: NOW + 9 * 60000 });
		assert.equal(await records.next(), NOW + PRUNE_MS);
		later(60000 + 1);
		assert.equal(await records.prune(), other.steps[0].at + PRUNE_MS);
		assert.deepEqual((value() as { id : number }[]).map((x) => x.id), [other.id]);
	});

	test("a record of several steps goes ten minutes after its last one, not its first", async () => {
		let value : unknown = [{ id: 1, until: NOW + KEEP_MS, steps: [step([11], NOW - 9 * 60000), step([13], NOW)] }];
		const records = new CloseRecords({ get: async () => value, set: async (v) => { value = v; } }, () => NOW + 2 * 60000);
		assert.equal(await records.prune(), NOW + PRUNE_MS);
		assert.equal(((await records.take(1)) as { id : number }).id, 1);
	});

	// B6
	test("a record lives 30 seconds after its close", async () => {
		const { records, later } = store();
		await records.add(step([11]));
		later(KEEP_MS - 1);
		assert.equal((await records.live()).length, 1);
		later(2);
		assert.equal((await records.live()).length, 0);
	});

	// R3
	test("Undo finds a record past its 30 seconds (a note held that long)", async () => {
		const { records, later } = store();
		const r = await records.add(step([11]));
		later(KEEP_MS + 60000);
		assert.deepEqual(await records.live(), []);
		assert.equal(((await records.take(r.id)) as { id : number }).id, r.id);
	});

	// R4
	test("records leave by Undo or by age: ten at most, none older than ten minutes; a second Undo of one is told apart", async () => {
		const { records, later } = store();
		const first = await records.add(step([11]));
		for (let i = 0; i < 10; i++) { later(10); await records.add(step([13])); }
		assert.equal(await records.take(first.id), undefined);
		const r = await records.add(step([14]));
		assert.equal(((await records.take(r.id)) as { id : number }).id, r.id);
		assert.equal(await records.take(r.id), "taken");
		const old = await records.add(step([12]));
		later(10 * 60000 + 1);
		await records.add(step([10]));
		assert.equal(await records.take(old.id), undefined);
	});

	// R6
	test("the first Undo notes the question as asked in the worker, before anything else", async () => {
		const { records } = store();
		const seen : string[] = [];
		const r = await records.add(step([11]));
		await startUndo(records, r.id, true, async () => { seen.push("asked"); });
		const r2 = await records.add(step([13]));
		assert.ok(await startUndo(records, r2.id, false, async () => { seen.push("again"); }));
		assert.deepEqual(seen, ["asked"]);
		// a failed write does not stop the Undo
		const r3 = await records.add(step([14]));
		assert.ok(await startUndo(records, r3.id, true, async () => { throw new Error("full"); }));
	});

	test("two closes at the same moment both keep their record", async () => {
		const { records } = store();
		const [a, b] = await Promise.all([records.add(step([11])), records.add(step([20, 21]))]);
		assert.notEqual(a.id, b.id);
		assert.equal((await records.live()).length, 2);
	});

	// Chrome resolves windows.remove at once and keeps the whole window open
	// while a page asks "Leave site?"; Leave closes it seconds later
	// (tabs.onRemoved with isWindowClosing, then windows.onRemoved; probe,
	// Chrome for Testing 154, 2026-12-20)
	test("a window an Undo found still open (Leave site?) that closes after all: one record with the window, also for a new worker", async () => {
		let value : unknown;
		const storage = { get: async () => value, set: async (v : unknown) => { value = v; } };
		const records = new CloseRecords(storage, () => NOW + 1000);
		const r = await records.add(step([20, 21]));
		const taken = await records.take(r.id) as { steps : CloseStep[] };
		await records.watch(taken, taken.steps[0].tabs);
		const later = new CloseRecords(storage, () => NOW + 5000);
		assert.equal(await later.tabClosed(21, 2, true), undefined);
		assert.equal(await later.tabClosed(20, 2, true), undefined);
		const made = (await later.windowClosed(2))!;
		assert.deepEqual(made.steps[0].tabs.map((t) => t.id), [20, 21]);
		assert.deepEqual(made.steps[0].windows.map((w) => w.id), [2]);
		assert.equal(closedText(made), "Closed a window with 2 tabs");
		assert.deepEqual(made.steps[0].orders, [[20, 21]]);
		assert.deepEqual((await later.live()).map((x) => x.id), [made.id]);
		assert.equal(await later.windowClosed(2), undefined);
	});

	// the window closes whole on Leave; after Stay the user closed the tab
	test("a watched window's tab that closes without it: no record, and the window is watched no more", async () => {
		const { records } = store();
		const r = await records.add(step([20, 21, 11]));
		await records.take(r.id);
		await records.watch(r, r.steps[0].tabs);
		assert.equal(await records.tabClosed(20, 2, false), undefined);
		assert.equal(await records.tabClosed(21, 2, true), undefined);
		assert.equal(await records.windowClosed(2), undefined);
		// a loose tab of the same close is still watched
		assert.deepEqual((await records.tabClosed(11, 1, false))!.steps[0].tabs.map((t) => t.id), [11]);
	});

	test("while nothing is watched, tabs that close read no storage (after the first look)", async () => {
		let gets = 0, value : unknown;
		const records = new CloseRecords({ get: async () => { gets++; return value; }, set: async (v) => { value = v; } }, () => NOW);
		for (let i = 0; i < 5; i++) { await records.tabClosed(i, 1, false); await records.windowClosed(i); }
		assert.equal(gets, 1);
		// a tab that closes right after the watch began, an older job still queued
		const r = await records.add(step([11]));
		const shown = records.markShown(r.id);
		void records.watch(r, r.steps[0].tabs);
		await shown;
		assert.ok(await records.tabClosed(11, 1, false));
	});

	test("a tab an Undo found still open that closes after all gets a record of its own; other closes write nothing", async () => {
		let sets = 0, value : unknown;
		const records = new CloseRecords({ get: async () => value, set: async (v) => { sets++; value = v; } }, () => NOW);
		const r = await records.add(step([11]));
		await records.take(r.id);
		await records.watch(r, r.steps[0].tabs);
		const before = sets;
		assert.equal(await records.tabClosed(99, 1, false), undefined);
		assert.equal(await records.windowClosed(7), undefined);
		assert.equal(sets, before);
		const made = (await records.tabClosed(11, 1, false))!;
		assert.deepEqual(made.steps[0].tabs.map((t) => t.id), [11]);
		assert.deepEqual(made.steps[0].windows, []);
		assert.equal(await records.tabClosed(11, 1, false), undefined);
	});

	test("when all of a close had closed is noted with it", async () => {
		const { records } = store();
		const r = await records.add(step([11]));
		await records.closed(r.id, NOW + 700);
		assert.equal((await records.take(r.id) as { steps : CloseStep[] }).steps[0].done, NOW + 700);
	});

	test("a watched tab closed again from here: that close's record stands for it", async () => {
		const { records } = store();
		const r = await records.add(step([11]));
		await records.watch(r, r.steps[0].tabs);
		await records.add(step([11]));
		assert.equal(await records.tabClosed(11, 1, false), undefined);
	});

	test("a watched tab goes a minute after the Undo (the prune alarm counts it)", async () => {
		const { records, later, value } = store();
		const r = await records.add(step([11]));
		await records.take(r.id);
		await records.watch(r, r.steps[0].tabs);
		assert.equal(await records.next(), NOW + WATCH_MS);
		later(WATCH_MS);
		assert.equal(await records.prune(), undefined);
		assert.equal(JSON.stringify(value()).includes("test/"), false);
		assert.equal(await records.tabClosed(11, 1, false), undefined);
	});

	test("what storage holds that is no record is left out", () => {
		assert.deepEqual(liveRecords(undefined, NOW), []);
		assert.deepEqual(liveRecords([null, { id: 1, until: NOW + 5, steps: [] }, { id: 2, until: NOW + 5, steps: [step([11])] }], NOW).map((r) => r.id), [2]);
	});
});

describe("the browser's recently closed list", () => {
	const sec = (ms : number) => Math.floor(ms / 1000);

	test("a window of one tab, closed as a tab: the tab's entry stands for the window", () => {
		const ws : OpenWindow[] = [{ id: 7, tabs: [{ id: 70, windowId: 7, index: 0, url: "https://x.test/" }] }];
		const s = closeStep(ws[0].tabs!, ws, NOW)!;
		s.windows[0].byTabs = true;
		const m = matchRecent({ steps: [s] }, [{ lastModified: sec(NOW), tab: { sessionId: "t", url: "https://x.test/" } }]);
		assert.equal(m.get(s.windows[0]), "t");
	});

	test("a loose tab and a window of one tab with the same address, closed one by one: each its own entry", () => {
		const url = "https://d.test/";
		const ws : OpenWindow[] = [
			{ id: 1, tabs: [{ id: 10, windowId: 1, index: 0, url }, { id: 11, windowId: 1, index: 1, url: "https://b.test/" }] },
			{ id: 2, tabs: [{ id: 20, windowId: 2, index: 0, url }] },
		];
		const s = closeStep([ws[0].tabs![0], ws[1].tabs![0]], ws, NOW)!;
		s.windows[0].byTabs = true;
		// Firefox, Opera: the window as a window
		const m = matchRecent({ steps: [s] }, [
			{ lastModified: sec(NOW), window: { sessionId: "w", tabs: [{ url }] } },
			{ lastModified: sec(NOW), tab: { sessionId: "t", url, index: 0 } },
		]);
		assert.deepEqual([m.get(s.windows[0]), m.get(s.tabs[0]), m.get(s.tabs[1])], ["w", "t", undefined]);
		// only the loose tab listed, and it says of which window: not the window's
		const loose = matchRecent({ steps: [s] }, [{ lastModified: sec(NOW), tab: { sessionId: "t", url, index: 0, windowId: 1 } }]);
		assert.equal(loose.get(s.windows[0]), undefined);
	});

	test("a later close's tab or window with the same address is not taken for an older one", () => {
		const mail = { url: "https://x.test/" };
		const list : Recent[] = [
			{ lastModified: sec(NOW + 4000), tab: { sessionId: "later", ...mail } },
			{ lastModified: sec(NOW), tab: { sessionId: "own", ...mail } },
		];
		const ws : OpenWindow[] = [{ id: 7, tabs: [{ id: 70, windowId: 7, index: 0, ...mail }, { id: 71, windowId: 7, index: 1, url: "https://y.test/" }] }];
		const loose = { ...closeStep([ws[0].tabs![0]], ws, NOW)!, done: NOW + 300 };
		assert.deepEqual([...matchRecent({ steps: [loose] }, list).values()], ["own"]);
		const one : OpenWindow[] = [{ id: 7, tabs: [ws[0].tabs![0]] }];
		const whole = { ...closeStep(one[0].tabs!, one, NOW)!, done: NOW + 300 };
		assert.deepEqual([...matchRecent({ steps: [whole] }, list).values()], ["own"]);
		// a close whose end is not known: as before, the newest
		delete whole.done;
		assert.deepEqual([...matchRecent({ steps: [whole] }, list).values()], ["later"]);
	});

	test("each tab: the first unused entry with its address, not older than the close", () => {
		const r = { steps: [step([11, 13])] };
		const m = matchRecent(r, [
			{ lastModified: sec(NOW - 60000), tab: { sessionId: "old", url: "https://d.test/" } },
			{ lastModified: sec(NOW), tab: { sessionId: "sd", url: "https://d.test/" } },
			{ lastModified: NOW, tab: { sessionId: "sb", url: "https://b.test/" } },
		]);
		assert.deepEqual([...m.values()].sort(), ["sb", "sd"]);
	});

	test("the same address three times in one close (or in two windows): the tab closed last takes the newest entry", () => {
		const ws : OpenWindow[] = [
			{ id: 1, tabs: [0, 1, 2, 3, 4].map((index) => ({ id: index, url: index % 2 ? "https://k" + index + ".test/" : "https://dup.test/", windowId: 1, index })) },
			{ id: 2, tabs: [{ id: 9, url: "https://dup.test/", windowId: 2, index: 0 }, { id: 8, url: "https://z.test/", windowId: 2, index: 1 }] },
		];
		const s = closeStep(tabsOf(ws, [0, 2, 4, 9]), ws, NOW)!;
		// closed in that order: the list holds the last first
		const m = matchRecent({ steps: [s] }, ["n9", "n4", "n2", "n0"].map((sessionId) => ({ tab: { sessionId, url: "https://dup.test/" } })));
		assert.deepEqual(s.tabs.map((t) => m.get(t)), ["n0", "n2", "n4", "n9"]);
	});

	test("two windows with the same addresses in one close: each gets its own entry (the window closed last, the newest)", () => {
		const ws : OpenWindow[] = [5, 6].map((id) => ({ id, tabs: ["a", "b"].map((u, index) => ({ id: id * 10 + index, url: "https://" + u + ".test/", windowId: id, index })) }));
		const s = closeStep(ws.flatMap((w) => w.tabs!), ws, NOW)!;
		const tabs = [{ url: "https://a.test/" }, { url: "https://b.test/" }];
		const m = matchRecent({ steps: [s] }, [{ window: { sessionId: "w6", tabs } }, { window: { sessionId: "w5", tabs } }]);
		assert.deepEqual(s.windows.map((w) => [w.id, m.get(w)]), [[5, "w5"], [6, "w6"]]);
	});

	test("a whole window: a window entry with its addresses in order; private ones are not looked up", () => {
		const r = { steps: [step([20, 21]), step([30])] };
		const m = matchRecent(r, [
			{ window: { sessionId: "other", tabs: [{ url: "https://y.test/" }, { url: "https://x.test/" }] } },
			{ window: { sessionId: "w", tabs: [{ url: "https://x.test/" }, { url: "https://y.test/" }] } },
			{ tab: { sessionId: "p", url: "https://p.test/" } },
		]);
		assert.deepEqual([...m.values()], ["w"]);
	});

	test("a tab with the same address closed by other means since (newer in the list): the entry at the tab's place is taken", () => {
		// b (index 1) and d (index 3) of window 1 closed left to right: d was at 2 when it closed
		const s = step([11, 13]);
		const m = matchRecent({ steps: [s] }, [
			{ tab: { sessionId: "other-d", url: "https://d.test/", index: 0, windowId: 0 } },
			{ tab: { sessionId: "other-b", url: "https://b.test/", index: 5, windowId: 0 } },
			{ tab: { sessionId: "d", url: "https://d.test/", index: 2, windowId: 0 } },
			{ tab: { sessionId: "b", url: "https://b.test/", index: 1, windowId: 0 } },
		]);
		assert.deepEqual(s.tabs.map((t) => m.get(t)), ["b", "d"]);
		// where the browser names the window: an entry of another window is not taken first
		const w = matchRecent({ steps: [step([11])] }, [
			{ tab: { sessionId: "w9", url: "https://b.test/", index: 1, windowId: 9 } },
			{ tab: { sessionId: "w1", url: "https://b.test/", index: 4, windowId: 1 } },
		]);
		assert.deepEqual([...w.values()], ["w1"]);
		// only an entry elsewhere: still taken
		assert.deepEqual([...matchRecent({ steps: [step([11])] }, [{ tab: { sessionId: "x", url: "https://b.test/", index: 7 } }]).values()], ["x"]);
	});

	// B3
	test("a one-tab window and a loose tab with the same address in one close: the loose tab keeps its own entry", () => {
		const ws : OpenWindow[] = [
			{ id: 1, tabs: [{ id: 1, url: "https://same.test/", windowId: 1, index: 0 }, { id: 2, url: "https://other.test/", windowId: 1, index: 1 }] },
			{ id: 4, tabs: [{ id: 40, url: "https://same.test/", windowId: 4, index: 0 }] },
		];
		const s = closeStep([ws[0].tabs![0], ws[1].tabs![0]], ws, NOW)!;
		// Chrome lists the window of one tab as a tab; the loose tab closed last
		const m = matchRecent({ steps: [s] }, [{ tab: { sessionId: "loose", url: "https://same.test/" } }, { tab: { sessionId: "solo", url: "https://same.test/" } }]);
		assert.equal(m.get(s.tabs.find((t) => t.windowId === 1)!), "loose");
		assert.equal(m.get(s.windows[0]), "solo");
	});
});

// a fake browser for the Undo
function fake(options : { recent? : Recent[], open? : { id : number, activeTabId? : number }[], refuse? : string[], failRestore? : string[] } = {}) {
	const calls : unknown[][] = [];
	let nextId = 100;
	let nextWindow = 50;
	const api : UndoBrowser = {
		firefox: false,
		openWindows: async () => options.open ?? [{ id: 1, activeTabId: 14 }],
		createTab: async (data) => {
			calls.push(["createTab", data]);
			if (data.url && options.refuse?.includes(data.url)) throw new Error("refused");
			return { id: nextId++, windowId: data.windowId };
		},
		createWindow: async (data) => {
			calls.push(["createWindow", data]);
			if (data.url && options.refuse?.includes(data.url)) throw new Error("refused");
			return { id: nextWindow++, tabId: nextId++ };
		},
		activate: async (tabId) => { calls.push(["activate", tabId]); },
		placeWindow: async (windowId, place) => { calls.push(["placeWindow", windowId, place]); },
	};
	if (options.recent) {
		api.recentlyClosed = async () => options.recent!;
		api.restore = async (sessionId) => {
			calls.push(["restore", sessionId]);
			if (options.failRestore?.includes(sessionId)) throw new Error("gone");
			if (sessionId.startsWith("w")) return { window: { id: 60 } };
			if (sessionId.startsWith("solo")) return { tab: { id: nextId++, windowId: 61 } };
			return { tab: { id: nextId++, windowId: 1 } };
		};
	}
	return { api, calls };
}
const record = (...steps : CloseStep[]) => ({ steps });

describe("the Undo", () => {
	test("by address: each tab at its old place, the active tab stays", async () => {
		const { api, calls } = fake();
		const result = await undoClose(record(step([11, 13])), api, false);
		assert.deepEqual(result, { total: 2, failed: 0 });
		assert.deepEqual(calls, [
			["createTab", { url: "https://b.test/", pinned: false, windowId: 1, index: 1 }],
			["createTab", { url: "https://d.test/", pinned: false, windowId: 1, index: 3 }],
			["activate", 14],
		]);
	});

	test("a tab closed while active is the active one again", async () => {
		const { api, calls } = fake();
		await undoClose(record(step([12])), api, false);
		assert.deepEqual(calls.at(-1), ["activate", 100]);
	});

	test("with the list: tabs through it, what it lacks or fails by address", async () => {
		const { api, calls } = fake({ failRestore: ["sd"], recent: [{ tab: { sessionId: "sd", url: "https://d.test/" } }, { tab: { sessionId: "sb", url: "https://b.test/" } }] });
		await undoClose(record(step([11, 13, 14])), api, true);
		assert.deepEqual(calls.filter((c) => c[0] === "restore").map((c) => c[1]), ["sd", "sb"]);
		assert.deepEqual(calls.filter((c) => c[0] === "createTab").map(urlOf), ["https://d.test/", "https://e.test/"]);
	});

	// C5
	test("without the list (no permission, or the first Undo): by address only", async () => {
		const { api, calls } = fake({ recent: [{ tab: { sessionId: "sb", url: "https://b.test/" } }] });
		await undoClose(record(step([11])), api, false);
		assert.deepEqual(calls.map((c) => c[0]), ["createTab", "activate"]);
	});

	test("a closed window by address: where it was, its tabs, its active tab, its state", async () => {
		const { api, calls } = fake();
		await undoClose(record(step([20, 21])), api, false);
		assert.deepEqual(calls, [
			["createWindow", { url: "https://x.test/", pinned: false, incognito: false, left: 100, top: 0, width: 1000, height: 700 }],
			["createTab", { url: "https://y.test/", pinned: false, windowId: 50, index: 1 }],
			["activate", 101],
			["placeWindow", 50, { state: "maximized" }],
		]);
	});

	test("a place the browser refuses: the window opens where the browser puts it; private stays private; a popup window as a popup", async () => {
		const { api, calls } = fake();
		const create = api.createWindow;
		api.createWindow = async (data) => {
			if (data.left !== undefined) throw new Error("Invalid value for bounds.");
			return create(data);
		};
		const ws : OpenWindow[] = [{ id: 9, incognito: true, type: "popup", left: 5000, tabs: [{ id: 90, url: "https://p.test/", windowId: 9, index: 0, incognito: true }] }];
		await undoClose(record(closeStep(ws[0].tabs!, ws, NOW)!), api, false);
		assert.deepEqual(calls[0], ["createWindow", { url: "https://p.test/", pinned: false, incognito: true, type: "popup" }]);
	});

	// B1
	test("an address the browser refuses: an empty tab holds its place, the window opens with its other tabs, one counted", async () => {
		const ws : OpenWindow[] = [{ id: 9, tabs: ["file:///x.html", "https://ok.test/"].map((url, index) => ({ id: 90 + index, url, windowId: 9, index })) }];
		const { api, calls } = fake({ refuse: ["file:///x.html"] });
		const result = await undoClose(record(closeStep(ws[0].tabs!, ws, NOW)!), api, false);
		assert.deepEqual(result, { total: 2, failed: 1 });
		assert.deepEqual(calls.filter((c) => c[0] !== "activate").map((c) => [c[0], urlOf(c)]), [
			["createWindow", "file:///x.html"], ["createWindow", undefined], ["createTab", "https://ok.test/"],
		]);
	});

	test("a container that is gone: the address opens without it", async () => {
		const ws : OpenWindow[] = [{ id: 1, tabs: [{ id: 1, url: "https://c.test/", windowId: 1, index: 0, cookieStoreId: "firefox-container-9" }, { id: 2, url: "https://k.test/", windowId: 1, index: 1 }] }];
		const { api, calls } = fake();
		const create = api.createTab;
		api.createTab = async (data) => { if (data.cookieStoreId) throw new Error("no container"); return create(data); };
		await undoClose(record(closeStep([ws[0].tabs![0]], ws, NOW)!), api, false);
		assert.deepEqual(calls[0][1], { url: "https://c.test/", pinned: false, windowId: 1, index: 0 });
	});

	test("Firefox: an about: page it will not open comes back as a new tab", async () => {
		const ws : OpenWindow[] = [{ id: 1, tabs: [{ id: 1, url: "about:config", windowId: 1, index: 0 }, { id: 2, url: "https://ok.test/", windowId: 1, index: 1 }] }];
		const { api, calls } = fake();
		api.firefox = true;
		await undoClose(record(closeStep([ws[0].tabs![0]], ws, NOW)!), api, false);
		assert.equal(urlOf(calls[0]), undefined);
	});

	test("tabs of a window closed since by other means open in one new window", async () => {
		const { api, calls } = fake({ open: [{ id: 2 }] });
		await undoClose(record(step([11, 13])), api, false);
		assert.deepEqual(calls.filter((c) => c[0] !== "activate").map((c) => [c[0], (c[1] as { windowId? : number }).windowId]), [["createWindow", undefined], ["createTab", 50]]);
	});

	test("a window noted as closing whole that is open after all: its tabs go back into it, no copy", async () => {
		const { api, calls } = fake({ open: [{ id: 1 }, { id: 2 }] });
		await undoClose(record(step([20, 21])), api, false);
		assert.deepEqual(calls.filter((c) => c[0] === "createTab").map((c) => (c[1] as { windowId : number }).windowId), [2, 2]);
		assert.equal(calls.filter((c) => c[0] === "createWindow").length, 0);
	});

	// B7
	test("a record of several closes: they come back at their places, the newest first", async () => {
		// a b c d e: b closed, then d (at 2 by then)
		const r = record(step([11]), step([13], NOW + 1000, without(11)));
		const { api, calls } = fake();
		await undoClose(r, api, false);
		assert.deepEqual(calls.filter((c) => c[0] === "createTab").map((c) => [urlOf(c), (c[1] as { index : number }).index]), [["https://d.test/", 2], ["https://b.test/", 1]]);
	});

	test("A B C: B closed, then A and C with the window: one window comes back, A B C, B active", async () => {
		const tab = (id : number, url : string, index : number, active = false) => ({ id, url: "https://" + url + ".test/", windowId: 9, index, active });
		const w1 : OpenWindow[] = [{ id: 9, tabs: [tab(1, "a", 0), tab(2, "b", 1, true), tab(3, "c", 2)] }];
		const w2 : OpenWindow[] = [{ id: 9, tabs: [tab(1, "a", 0), tab(3, "c", 1, true)] }];
		const r = record(closeStep([w1[0].tabs![1]], w1, NOW)!, closeStep(w2[0].tabs!, w2, NOW + 1000)!);
		const { api, calls } = fake({ open: [] });
		await undoClose(r, api, false);
		assert.deepEqual(calls.map((c) => c[0]), ["createWindow", "createTab", "activate", "createTab", "activate"]);
		assert.deepEqual(calls[3][1], { url: "https://b.test/", pinned: false, windowId: 50, index: 1 });
		assert.deepEqual(calls.at(-1), ["activate", 102]);
	});

	// R1, B2
	test("a tab whose page said Stay (still open at Undo) is left alone and not counted; nothing at all: nothing to do", async () => {
		const { api, calls } = fake({ open: [{ id: 1, activeTabId: 14, tabIds: [10, 11, 12, 14] }] });
		const r1 = await undoClose(record(step([11, 13])), api, false);
		assert.deepEqual([r1.total, r1.failed], [1, 0]);
		assert.deepEqual(calls.filter((c) => c[0] === "createTab").map(urlOf), ["https://d.test/"]);
		const none = fake({ open: [{ id: 1, tabIds: [10, 11, 12, 13, 14] }, { id: 2, tabIds: [20, 21] }] });
		const r2 = await undoClose(record(step([11, 13]), step([20, 21])), none.api, false);
		assert.deepEqual([r2.total, r2.failed], [0, 0]);
		assert.deepEqual(none.calls, []);
	});

	test("the tabs left alone are told before anything opens (their page may still ask Leave site?)", async () => {
		const { api, calls } = fake({ open: [{ id: 1, tabIds: [10, 11, 12, 14] }] });
		let told : number[] = [];
		api.stillOpen = async (tabs) => { assert.deepEqual(calls, []); told = tabs.map((t) => t.id); throw new Error("full"); };
		assert.deepEqual(await undoClose(record(step([11, 13])), api, false), { total: 1, failed: 0 });
		assert.deepEqual(told, [11]);
	});

	test("a window that cannot be opened, or a tab of it: counted", async () => {
		const none = fake({ open: [{ id: 1 }] });
		none.api.createWindow = async () => { throw new Error("no window"); };
		assert.deepEqual(await undoClose(record(step([20, 21])), none.api, false), { total: 2, failed: 2 });
		const { api } = fake({ open: [{ id: 1 }], refuse: ["https://y.test/"] });
		assert.deepEqual(await undoClose(record(step([20, 21])), api, false), { total: 2, failed: 1 });
	});

	test("Firefox: a plain address opens with it", async () => {
		const { api, calls } = fake();
		api.firefox = true;
		await undoClose(record(step([11])), api, false);
		assert.deepEqual(calls.filter((c) => c[0] === "createTab").map(urlOf), ["https://b.test/"]);
	});

	test("a window an older close noted, opened again for a newer close: the older close's tabs go into it, one window", async () => {
		const tab = (id : number, url : string, index : number) => ({ id, url: "https://" + url + ".test/", windowId: 9, index });
		const older = closeStep([tab(1, "a", 0), tab(2, "b", 1)], [{ id: 9, tabs: [tab(1, "a", 0), tab(2, "b", 1)] }], NOW)!;
		const newer = closeStep([tab(3, "c", 0)], [{ id: 9, tabs: [tab(3, "c", 0)] }], NOW + 1000)!;
		const { api, calls } = fake({ open: [] });
		await undoClose(record(older, newer), api, false);
		assert.equal(calls.filter((c) => c[0] === "createWindow").length, 1);
		assert.deepEqual(calls.filter((c) => c[0] === "createTab").map((c) => (c[1] as { windowId : number }).windowId), [50, 50]);
	});

	test("a tab closed twice (Stay the first time) comes back once", async () => {
		const { api, calls } = fake();
		const result = await undoClose(record(step([11, 13]), step([11], NOW + 1000)), api, false);
		assert.deepEqual(result, { total: 2, failed: 0 });
		assert.deepEqual(calls.filter((c) => c[0] === "createTab").map(urlOf).sort(), ["https://b.test/", "https://d.test/"]);
	});

	// R7
	test("Firefox: a new tab that comes back as a new tab is not counted as lost", async () => {
		const { api } = fake();
		api.firefox = true;
		const ws : OpenWindow[] = [{ id: 1, tabs: [{ id: 91, url: "about:newtab", windowId: 1, index: 0 }, { id: 92, url: "https://k.test/", windowId: 1, index: 1 }] }];
		assert.deepEqual(await undoClose(record(closeStep([ws[0].tabs![0]], ws, NOW)!), api, false), { total: 1, failed: 0 });
	});

	test("Firefox: an about: page that comes back empty is counted", async () => {
		const ws : OpenWindow[] = [{ id: 1, tabs: [{ id: 1, url: "about:config", windowId: 1, index: 0 }, { id: 2, url: "https://ok.test/", windowId: 1, index: 1 }] }];
		const { api } = fake();
		api.firefox = true;
		assert.deepEqual(await undoClose(record(closeStep([ws[0].tabs![0]], ws, NOW)!), api, false), { total: 1, failed: 1 });
	});

	// B3
	test("a one-tab window listed as a tab: its place in the new window only; an open window is never moved", async () => {
		const ws : OpenWindow[] = [
			{ id: 1, tabs: [{ id: 1, url: "https://same.test/", windowId: 1, index: 0 }, { id: 2, url: "https://other.test/", windowId: 1, index: 1 }] },
			{ id: 4, left: 1900, top: 10, width: 700, height: 500, state: "maximized", tabs: [{ id: 40, url: "https://same.test/", windowId: 4, index: 0 }] },
		];
		const s = closeStep([ws[0].tabs![0], ws[1].tabs![0]], ws, NOW)!;
		const { api, calls } = fake({ open: [{ id: 1 }], recent: [{ tab: { sessionId: "loose", url: "https://same.test/" } }, { tab: { sessionId: "solo", url: "https://same.test/" } }] });
		const result = await undoClose(record(s), api, true);
		assert.deepEqual(result, { total: 2, failed: 0 });
		assert.deepEqual(calls.filter((c) => c[0] !== "activate"), [
			["restore", "solo"],
			["placeWindow", 61, { left: 1900, top: 10, width: 700, height: 500 }],
			["placeWindow", 61, { state: "maximized" }],
			["restore", "loose"],
		]);
	});

	test("a tab's note Undone before the note of its window, closed after it: the window still gets its place and state", async () => {
		const tabs = ["x", "y"].map((u, index) => ({ id: 20 + index, url: "https://" + u + ".test/", windowId: 2, index }));
		const win = { id: 2, left: 1900, top: 10, width: 700, height: 500, state: "maximized" };
		const one = closeStep([tabs[0]], [{ ...win, tabs }], NOW)!;
		const rest = closeStep([tabs[1]], [{ ...win, tabs: [tabs[1]] }], NOW + 1000)!;
		const reopened = newReopened();
		const first = fake({ open: [{ id: 1 }] });
		await undoClose(record(one), first.api, false, reopened);
		assert.deepEqual(first.calls.map((c) => c[0]), ["createWindow"]);
		const second = fake({ open: [{ id: 1 }, { id: 50 }] });
		await undoClose(record(rest), second.api, false, reopened);
		assert.deepEqual(second.calls.filter((c) => c[0] !== "activate"), [
			["placeWindow", 50, { left: 1900, top: 10, width: 700, height: 500 }],
			["placeWindow", 50, { state: "maximized" }],
			["createTab", { url: "https://y.test/", pinned: false, windowId: 50, index: 1 }],
		]);
	});
});

// A fake browser that keeps its windows and tab places, for closes and Undos
// one after the other (each close its own record, Undone in any order).
function browserState(rows : string[][]) {
	let nextTab = 1, nextWindow = 1;
	const windows = new Map<number, number[]>();
	const urls = new Map<number, string>();
	const add = (row : string[]) => {
		const id = nextWindow++;
		windows.set(id, row.map((u) => { const t = nextTab++; urls.set(t, u); return t; }));
		return id;
	};
	rows.forEach(add);
	// tab groups: a group goes with its last tab, as in the browser
	const groups = new Map<number, TabGroup>();
	const member = new Map<number, number>();
	let nextGroup = 70;
	const tidy = () => {
		for (const t of [...member.keys()]) if (!where(t)) member.delete(t);
		for (const g of [...groups.keys()]) if (![...member.values()].includes(g)) groups.delete(g);
	};
	const group = (windowId : number, ids : number[], props : Partial<TabGroup> = {}) => {
		const id = nextGroup++;
		groups.set(id, { id, windowId, title: "", color: "grey", collapsed: false, ...props });
		for (const t of ids) member.set(t, id);
		return id;
	};
	const groupCalls : string[] = [];
	const where = (tabId : number) => [...windows].find(([, ids]) => ids.includes(tabId));
	const insert = (windowId : number, tabId : number, index : number) => {
		const ids = windows.get(windowId)!;
		ids.splice(Math.max(0, Math.min(index, ids.length)), 0, tabId);
	};
	const pull = (tabId : number) => {
		const w = where(tabId);
		if (!w) return;
		w[1].splice(w[1].indexOf(tabId), 1);
		if (w[1].length === 0) windows.delete(w[0]);
	};
	const close = {
		windows: async () : Promise<OpenWindow[]> => [...windows].map(([id, ids]) => ({ id, tabs: ids.map((t, index) => ({ id: t, url: urls.get(t), windowId: id, index, groupId: member.get(t) ?? -1 })) })),
		groups: async () => new Map(groups),
		tabIds: async (id : number) => [...(windows.get(id) || [])],
		removeWindow: async (id : number) => { windows.delete(id); tidy(); },
		removeTab: async (id : number) => { pull(id); tidy(); },
	};
	const undo : UndoBrowser = {
		firefox: false,
		openWindows: async () => [...windows].map(([id, ids]) => ({ id, tabIds: [...ids] })),
		createTab: async (d) => { const t = nextTab++; urls.set(t, d.url || ""); insert(d.windowId, t, d.index); if (d.groupId !== undefined && groups.has(d.groupId)) member.set(t, d.groupId); return { id: t, windowId: d.windowId }; },
		createWindow: async (d) => { const id = add([d.url || ""]); return { id, tabId: windows.get(id)![0] }; },
		activate: async () => {},
		placeWindow: async () => {},
		windowTabIds: async (windowId) => [...(windows.get(windowId) || [])],
		moveTab: async (tabId, index) => { const w = where(tabId)!; pull(tabId); insert(w[0], tabId, index); },
		groups: {
			list: async () => new Map([...groups].map(([id, g]) => [id, { ...g }])),
			tabs: async () => new Map([...windows].flatMap(([windowId, ids]) => ids.map((t) => [t, { windowId, groupId: member.get(t) ?? -1, active: false }] as const))),
			join: async (ids, id) => { groupCalls.push("join"); for (const t of ids) member.set(t, id); },
			make: async (ids, windowId) => { groupCalls.push("make"); return group(windowId, ids); },
			update: async (id, props) => { groupCalls.push("update " + Object.keys(props).join()); Object.assign(groups.get(id)!, props); },
		},
	};
	const id = (u : string) => [...urls].filter(([t]) => where(t)).find(([, v]) => v === u)![0];
	const shape = () => [...windows.values()].map((ids) => ids.map((t) => urls.get(t)).join(" ")).join(" | ");
	// each close a second after the one before
	let clock = NOW;
	const closeTabs = async (names : string[]) => ({ steps: [(await closeAndNote(names.map(id), undefined, close, clock += 1000, async () => {}))!] });
	const closeWindowOf = async (name : string) => ({ steps: [(await closeAndNote([], where(id(name))![0], close, clock += 1000, async () => {}))!] });
	// each group: its name, color, collapsed or not, and its tabs
	const grouped = () => [...groups.values()].map((g) => g.title + " " + g.color + (g.collapsed ? " collapsed" : "") + ": " + [...windows.values()].flat().filter((t) => member.get(t) === g.id).map((t) => urls.get(t)).join(" ")).sort().join(" | ");
	return { undo, shape, closeTabs, closeWindowOf, windows, id, group, groups, grouped, groupCalls };
}

describe("Undos one after the other (each close its own record)", () => {
	test("A B C D E: B closed, then D; Undo B first, then D (and the other way round): A B C D E", async () => {
		for (const order of [[0, 1], [1, 0]]) {
			const b = browserState([["A", "B", "C", "D", "E"]]);
			const reopened = newReopened();
			const records = [await b.closeTabs(["B"]), await b.closeTabs(["D"])];
			assert.equal(b.shape(), "A C E");
			for (const i of order) await undoClose(records[i], b.undo, false, reopened);
			assert.equal(b.shape(), "A B C D E", "order " + order);
		}
	});

	test("D closed, then B; Undo D first, then B: A B C D E", async () => {
		const b = browserState([["A", "B", "C", "D", "E"]]);
		const reopened = newReopened();
		const d = await b.closeTabs(["D"]), bb = await b.closeTabs(["B"]);
		await undoClose(d, b.undo, false, reopened);
		await undoClose(bb, b.undo, false, reopened);
		assert.equal(b.shape(), "A B C D E");
	});

	test("B and C closed together, then D: Undo in either order: A B C D E", async () => {
		for (const order of [[0, 1], [1, 0]]) {
			const b = browserState([["A", "B", "C", "D", "E"]]);
			const reopened = newReopened();
			const records = [await b.closeTabs(["B", "C"]), await b.closeTabs(["D"])];
			for (const i of order) await undoClose(records[i], b.undo, false, reopened);
			assert.equal(b.shape(), "A B C D E", "order " + order);
		}
	});

	test("A B C: B closed, then the window (A C); both Undos in either order: one window, A B C", async () => {
		for (const order of [[0, 1], [1, 0]]) {
			const b = browserState([["A", "B", "C"], ["X"]]);
			const reopened = newReopened();
			const records = [await b.closeTabs(["B"]), await b.closeWindowOf("A")];
			assert.equal(b.shape(), "X");
			for (const i of order) await undoClose(records[i], b.undo, false, reopened);
			assert.equal(b.shape(), "X | A B C", "order " + order);
		}
	});

	test("a tab moved after it came back: closed and Undone again, it goes back where it was moved to", async () => {
		const b = browserState([["A", "B", "C"], ["X"]]);
		const reopened = newReopened();
		await undoClose(await b.closeTabs(["B"]), b.undo, false, reopened);
		assert.equal(b.shape(), "A B C | X");
		const row = b.windows.get(1)!;
		await b.undo.moveTab!(row[1], 0);
		assert.equal(b.shape(), "B A C | X");
		await undoClose(await b.closeTabs(["B"]), b.undo, false, reopened);
		assert.equal(b.shape(), "B A C | X");
	});

	test("a tab two closes noted (its page asked Leave site?) comes back once, whichever is Undone first", async () => {
		for (const order of [[0, 1], [1, 0]]) {
			const b = browserState([["A", "B", "C"]]);
			const reopened = newReopened();
			// noted twice before it closed; it is gone at the end
			const first = await b.closeTabs(["B"]), again = { steps: [{ ...first.steps[0], at: first.steps[0].at + 500 }] };
			for (const i of order) await undoClose([first, again][i], b.undo, false, reopened);
			assert.equal(b.shape(), "A B C", "order " + order);
		}
	});

	test("a window closed again after an Undo opened it: the Undos of its older and newer closes give one window", async () => {
		const b = browserState([["A", "B", "C"], ["X"]]);
		const reopened = newReopened();
		const ab = await b.closeTabs(["A", "B"]), c = await b.closeTabs(["C"]);
		await undoClose(c, b.undo, false, reopened);
		const again = await b.closeTabs(["C"]);
		await undoClose(ab, b.undo, false, reopened);
		await undoClose(again, b.undo, false, reopened);
		assert.equal(b.shape(), "X | A B C");
	});

	test("another tab moved far away meanwhile does not take the tab along", async () => {
		const b = browserState([["A", "B", "C", "D", "E", "F"]]);
		const c = await b.closeTabs(["C"]);
		await b.undo.moveTab!(b.windows.get(1)![0], 4);
		assert.equal(b.shape(), "B D E F A");
		await undoClose(c, b.undo, false);
		assert.equal(b.shape(), "B C D E F A");
	});

	test("a window of 300 tabs: one closed, then the window; the window Undone, then the tab: the old order", async () => {
		const b = browserState([Array.from({ length: 300 }, (_, i) => "t" + i)]);
		const reopened = newReopened(), before = b.shape();
		const one = await b.closeTabs(["t50"]), w = await b.closeWindowOf("t0");
		await undoClose(w, b.undo, false, reopened);
		await undoClose(one, b.undo, false, reopened);
		assert.equal(b.shape(), before);
	});

	test("a window the list brings back: its tabs' new ids count for the Undos of other closes of it", async () => {
		const b = browserState([["A", "B", "C", "D", "E"], ["X"]]);
		const reopened = newReopened();
		const bb = await b.closeTabs(["B"]), d = await b.closeTabs(["D"]), w = await b.closeWindowOf("A");
		assert.equal(b.shape(), "X");
		b.undo.recentlyClosed = async () => [{ window: { sessionId: "w", tabs: [{ url: "A" }, { url: "C" }, { url: "E" }] } }];
		b.undo.restore = async () => {
			const made = (await b.undo.createWindow({ url: "A", pinned: false, incognito: false }))!;
			await b.undo.createTab({ url: "C", pinned: false, windowId: made.id!, index: 1 });
			await b.undo.createTab({ url: "E", pinned: false, windowId: made.id!, index: 2 });
			return { window: { id: made.id } };
		};
		await undoClose(w, b.undo, true, reopened);
		delete b.undo.recentlyClosed;
		delete b.undo.restore;
		await undoClose(bb, b.undo, false, reopened);
		await undoClose(d, b.undo, false, reopened);
		assert.equal(b.shape(), "X | A B C D E");
	});

	test("what Undos opened again outlives the worker (kept in storage): a tab then its window, Undo the window, then the tab: one window", async () => {
		const b = browserState([["A", "B", "C"], ["X"]]);
		const bb = await b.closeTabs(["B"]), w = await b.closeWindowOf("A");
		const first = newReopened();
		await undoClose(w, b.undo, false, first);
		const stored = JSON.parse(JSON.stringify(reopenedToStore(first)));
		assert.equal(JSON.stringify(stored).includes(String.fromCharCode(34) + "A" + String.fromCharCode(34)), false);
		await undoClose(bb, b.undo, false, reopenedFromStore(stored, NOW));
		assert.equal(b.shape(), "X | A B C");
		assert.deepEqual(reopenedFromStore(stored, NOW), first);
		// orders go twice PRUNE_MS after their close; nonsense is left out
		assert.equal(reopenedFromStore(stored, NOW + 2 * PRUNE_MS + 10000).orders.length, 0);
		assert.deepEqual(reopenedFromStore({ windows: [[1, "x"]], tabs: "no", orders: [{ at: NOW, ids: ["a"] }] }, NOW), newReopened());
	});

	test("through the list: the browser puts a tab back at its old place, it is moved next to its neighbours", async () => {
		const b = browserState([["A", "B", "C", "D", "E"]]);
		const reopened = newReopened();
		const bb = await b.closeTabs(["B"]), d = await b.closeTabs(["D"]);
		await undoClose(bb, b.undo, false, reopened);
		// D noted at 2: the list's restore puts it there, as a browser does
		b.undo.recentlyClosed = async () => [{ tab: { sessionId: "d", url: "D" } }];
		b.undo.restore = async () => { const t = (await b.undo.createTab({ url: "D", pinned: false, windowId: 1, index: 2 }))!; return { tab: t }; };
		await undoClose(d, b.undo, true, reopened);
		assert.equal(b.shape(), "A B C D E");
	});
});

describe("Undos one after the other, at random", () => {
	test("random closes of one window's tabs (up to the whole window), Undone in random order: the window as it was", async () => {
		let seed = 7;
		const rnd = (n : number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
		const fails : string[] = [];
		for (let run = 0; run < 400; run++) {
			const names = "ABCDEFGH".slice(0, 3 + rnd(6)).split("");
			const b = browserState([names, ["X"]]);
			const reopened = newReopened();
			const records : { steps : CloseStep[] }[] = [];
			let left = [...names];
			while (left.length && records.length < 4) {
				const pick = left.filter(() => rnd(3) === 0);
				if (!pick.length) pick.push(left[rnd(left.length)]);
				records.push(await b.closeTabs(pick));
				left = left.filter((n) => !pick.includes(n));
			}
			const order = records.map((_, i) => i).sort(() => rnd(3) - 1);
			for (const i of order) await undoClose(records[i], b.undo, false, reopened);
			const got = b.shape();
			if (got !== "X | " + names.join(" ") && got !== names.join(" ") + " | X") fails.push(records.map((r) => r.steps[0].tabs.map((t) => t.url).join("")).join(",") + " undo " + order.join("") + " -> " + got);
		}
		assert.deepEqual(fails.slice(0, 8), []);
	});
});

describe("Undos one after the other, at random, two windows, by address or through the list", () => {
	test("random closes across two windows, Undone in random order: both windows as they were", async () => {
		let seed = 11;
		const rnd = (n : number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
		const fails : string[] = [];
		for (let run = 0; run < 400; run++) {
			const a = "ABCDEF".slice(0, 2 + rnd(5)).split(""), z = "UVWXYZ".slice(0, 1 + rnd(5)).split("");
			const b = browserState([a, z]);
			const list = rnd(2) === 0;
			if (list) {
				// a browser's list: restores at the old place in the old window
				// when that is open, else in a new window
				let closed : { sid : string, url : string, windowId : number, index : number }[] = [];
				let sids = 0;
				const close = b.closeTabs;
				(b as { closeTabs : typeof close }).closeTabs = async (names) => {
					const r = await close(names);
					for (const t of r.steps[0].tabs) if (!r.steps[0].windows.length) closed.unshift({ sid: "s" + sids++, url: t.url, windowId: t.windowId, index: t.index });
					return r;
				};
				b.undo.recentlyClosed = async () => closed.map((c) => ({ tab: { sessionId: c.sid, url: c.url } }));
				b.undo.restore = async (sessionId) => {
					const c = closed.find((x) => x.sid === sessionId)!;
					closed = closed.filter((x) => x !== c);
					if (b.windows.has(c.windowId)) return { tab: (await b.undo.createTab({ url: c.url, pinned: false, windowId: c.windowId, index: c.index }))! };
					throw new Error("window gone");
				};
			}
			const reopened = newReopened();
			const records : { steps : CloseStep[] }[] = [];
			let left = [...a, ...z];
			while (left.length > 1 && records.length < 4) {
				const pick = left.filter(() => rnd(3) === 0);
				if (!pick.length) pick.push(left[rnd(left.length)]);
				if (pick.length === left.length) pick.pop();
				records.push(await b.closeTabs(pick));
				left = left.filter((n) => !pick.includes(n));
			}
			const order = records.map((_, i) => i).sort(() => rnd(3) - 1);
			for (const i of order) await undoClose(records[i], b.undo, list, reopened);
			const got = b.shape().split(" | ").sort().join(" | ");
			const want = [a.join(" "), z.join(" ")].sort().join(" | ");
			if (got !== want) fails.push((list ? "list " : "") + records.map((r) => r.steps[0].tabs.map((t) => t.url).join("")).join(",") + " undo " + order.join("") + " -> " + got);
		}
		assert.deepEqual(fails.slice(0, 8), []);
	});
});

describe("Undo and tab groups", () => {
	const work = { title: "Work", color: "red" as const };

	test("a close notes the groups of its tabs, and no other", async () => {
		const b = browserState([["A", "B", "C"]]);
		const g = b.group(1, [b.id("A")], work);
		b.group(1, [b.id("C")], { title: "Other" });
		assert.deepEqual((await b.closeTabs(["A", "B"])).steps[0].groups, [{ id: g, title: "Work", color: "red", collapsed: false }]);
	});

	test("without the groups (Show tab groups off): nothing noted, nothing made", async () => {
		const b = browserState([["A", "B", "C"]]);
		b.group(1, [b.id("A"), b.id("B")], work);
		const r = await b.closeTabs(["A", "B"]);
		delete r.steps[0].groups;
		delete b.undo.groups;
		assert.deepEqual(await undoClose(r, b.undo, false), { total: 2, failed: 0 });
		assert.equal(b.shape(), "A B C");
		assert.deepEqual(b.groupCalls, []);
	});

	test("one tab of a group that is still open: back in it; a rename since stays", async () => {
		const b = browserState([["A", "B", "C"]]);
		const g = b.group(1, [b.id("A"), b.id("B")], work);
		const r = await b.closeTabs(["B"]);
		b.groups.get(g)!.title = "Renamed";
		await undoClose(r, b.undo, false);
		assert.equal(b.grouped(), "Renamed red: A B");
	});

	test("every tab of a group closed: the group is made again, with name, color and collapsed state", async () => {
		const b = browserState([["A", "B", "C"]]);
		b.group(1, [b.id("A"), b.id("B")], { ...work, collapsed: true });
		const r = await b.closeTabs(["A", "B"]);
		assert.equal(b.grouped(), "");
		await undoClose(r, b.undo, false);
		assert.equal(b.shape(), "A B C");
		assert.equal(b.grouped(), "Work red collapsed: A B");
	});

	test("a group's tabs closed one by one, Undone in either order: one group", async () => {
		for (const order of [[0, 1], [1, 0]]) {
			const b = browserState([["A", "B", "C"]]);
			b.group(1, [b.id("A"), b.id("B")], work);
			const records = [await b.closeTabs(["A"]), await b.closeTabs(["B"])];
			// kept over a worker that stopped in between
			let reopened = newReopened();
			for (const i of order) {
				await undoClose(records[i], b.undo, false, reopened);
				reopened = reopenedFromStore(JSON.parse(JSON.stringify(reopenedToStore(reopened))), NOW);
			}
			assert.equal(b.shape(), "A B C");
			assert.equal(b.grouped(), "Work red: A B", "order " + order);
		}
	});

	test("a window with two groups: both back in the new window", async () => {
		const b = browserState([["A", "B", "C", "D"], ["X"]]);
		b.group(1, [b.id("A"), b.id("B")], work);
		b.group(1, [b.id("C")], { title: "Two", color: "blue", collapsed: true });
		const r = await b.closeWindowOf("A");
		await undoClose(r, b.undo, false);
		assert.equal(b.shape(), "X | A B C D");
		assert.equal(b.grouped(), "Two blue collapsed: C | Work red: A B");
		assert.deepEqual([...b.groups.values()].map((g) => g.windowId), [3, 3]);
	});

	test("a group that is every tab of its window (Delete group): the window is back with it", async () => {
		const b = browserState([["A", "B"], ["X"]]);
		b.group(1, [b.id("A"), b.id("B")], work);
		const r = await b.closeTabs(["A", "B"]);
		assert.equal(b.shape(), "X");
		await undoClose(r, b.undo, false);
		assert.equal(b.shape(), "X | A B");
		assert.equal(b.grouped(), "Work red: A B");
	});

	test("a group the browser's own list brought back is not made twice", async () => {
		const b = browserState([["A", "B", "C"]]);
		b.group(1, [b.id("A"), b.id("B")], work);
		const r = await b.closeTabs(["A", "B"]);
		let made : number | undefined;
		b.undo.recentlyClosed = async () => [{ tab: { sessionId: "B", url: "B" } }, { tab: { sessionId: "A", url: "A" } }];
		b.undo.restore = async (url) => {
			const tab = (await b.undo.createTab({ url, pinned: false, windowId: 1, index: 0 }))!;
			// the first tab brings its group, the second one lands beside it
			if (made === undefined) made = b.group(1, [tab.id!]);
			return { tab };
		};
		await undoClose(r, b.undo, true);
		assert.equal(b.shape(), "A B C");
		assert.equal(b.grouped(), "Work red: A B");
		assert.deepEqual(b.groupCalls, ["join", "update title,color"]);
	});

	test("a group that holds the active tab is not collapsed", async () => {
		const b = browserState([["A", "B"]]);
		b.group(1, [b.id("A")], { ...work, collapsed: true });
		const r = await b.closeTabs(["A"]);
		const tabs = b.undo.groups!.tabs;
		b.undo.groups!.tabs = async () => new Map([...await tabs()].map(([id, t]) => [id, { ...t, active: true }]));
		await undoClose(r, b.undo, false);
		assert.equal(b.grouped(), "Work red: A");
	});

	test("a worker without the tabGroups API: grouped again, one group, without name and color", async () => {
		for (const order of [[0, 1], [1, 0]]) {
			const b = browserState([["A", "B", "C"]]);
			b.group(1, [b.id("A"), b.id("B")], { ...work, collapsed: true });
			// the popup's groups are noted (closeTabs' `known`)
			const records = [await b.closeTabs(["A"]), await b.closeTabs(["B"])];
			assert.equal(records[1].steps[0].groups![0].title, "Work");
			b.undo.groups!.list = async () => new Map();
			b.undo.groups!.update = async () => {};
			const reopened = newReopened();
			for (const i of order) await undoClose(records[i], b.undo, false, reopened);
			assert.equal(b.grouped(), " grey: A B", "order " + order);
			assert.equal(b.groupCalls.filter((c) => c === "make").length, 1);
		}
	});

	test("without the API a group that is still open takes its tab back", async () => {
		const b = browserState([["A", "B", "C"]]);
		b.group(1, [b.id("A"), b.id("B")], work);
		const r = await b.closeTabs(["B"]);
		b.undo.groups!.list = async () => new Map();
		await undoClose(r, b.undo, false);
		assert.equal(b.grouped(), "Work red: A B");
		assert.deepEqual(b.groupCalls, []);
	});

	test("a group call the browser refuses fails no tab", async () => {
		const b = browserState([["A", "B"]]);
		b.group(1, [b.id("A")], work);
		const r = await b.closeTabs(["A"]);
		b.undo.groups!.make = async () => { throw new Error("no"); };
		assert.deepEqual(await undoClose(r, b.undo, false), { total: 1, failed: 0 });
		assert.equal(b.shape(), "A B");
	});

	test("a tab whose page said Leave after an Undo: its new record has the group", async () => {
		const b = browserState([["A", "B"]]);
		b.group(1, [b.id("A")], work);
		const r = await b.closeTabs(["A"]);
		let kept : unknown = [];
		const records = new CloseRecords({ get: async () => kept, set: async (l) => { kept = l; } }, () => NOW);
		await records.watch(r, r.steps[0].tabs);
		const made = await records.tabClosed(r.steps[0].tabs[0].id, 1, false);
		assert.deepEqual(made!.steps[0].groups!.map((g) => g.title), ["Work"]);
	});
});
