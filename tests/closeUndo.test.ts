"use strict";

// Unit tests for the Undo of closing open tabs and windows
// (src/helpers/closeUndo.ts): what is noted before a close, how tabs are
// closed, how they are found in the browser's recently closed list, and how
// they come back (through that list, or by address).
// Run with: npm test  (== node --test tests/)

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { closeStep, joinClose, closedText, closedCounts, notReopenedText, closePlan, matchRecent, undoClose, asksForSessions, wholeWindows, livePending } from "../src/helpers/closeUndo.ts";
import type { CloseRecord, CloseUndoBrowser, OpenWindowLike, RecentLike } from "../src/helpers/closeUndo.ts";

const NOW = 1_900_000_000_000;

// window 1: a b c d e (c active, a pinned), window 2: x y, window 3 (private): p
const windows = () : OpenWindowLike[] => [
	{ id: 1, left: 10, top: 20, width: 800, height: 600, state: "normal", tabs: ["a", "b", "c", "d", "e"].map((u, index) => ({ id: 10 + index, url: "https://" + u + ".test/", windowId: 1, index, pinned: index === 0, active: index === 2 })) },
	{ id: 2, left: 100, top: 0, width: 1000, height: 700, state: "maximized", tabs: ["x", "y"].map((u, index) => ({ id: 20 + index, url: "https://" + u + ".test/", windowId: 2, index, active: index === 1 })) },
	{ id: 3, incognito: true, tabs: [{ id: 30, url: "https://p.test/", windowId: 3, index: 0, active: true, incognito: true }] },
];
const tabsOf = (ids : number[]) => windows().flatMap((w) => w.tabs || []).filter((t) => ids.includes(t.id!));
const step = (ids : number[], at = NOW) => closeStep(tabsOf(ids), windows(), at)!;
const record = (...steps : number[][]) : CloseRecord => steps.reduce<CloseRecord | null>((r, ids, i) => joinClose(r, step(ids, NOW + i * 1000)), null)!;

describe("what is noted before a close", () => {
	test("each tab with its address, window, place, pin and whether it was active", () => {
		const s = step([10, 12]);
		assert.deepEqual(s.tabs, [
			{ id: 10, url: "https://a.test/", windowId: 1, index: 0, pinned: true, active: false, incognito: false },
			{ id: 12, url: "https://c.test/", windowId: 1, index: 2, pinned: false, active: true, incognito: false },
		]);
		assert.deepEqual(s.windows, []);
		assert.equal(s.at, NOW);
	});

	test("a window all of whose tabs close is noted with its place and state", () => {
		const s = step([20, 21, 11]);
		assert.deepEqual(s.windows, [{ id: 2, incognito: false, left: 100, top: 0, width: 1000, height: 700, state: "maximized" }]);
		assert.equal(s.tabs.length, 3);
	});

	test("a tab that is still loading is noted with the address it is going to", () => {
		const s = closeStep([{ id: 5, windowId: 1, index: 0, pendingUrl: "https://new.test/" }], [], NOW)!;
		assert.equal(s.tabs[0].url, "https://new.test/");
		// navigating: url is still the page it leaves
		const both = closeStep([{ id: 5, windowId: 1, index: 0, url: "https://old.test/", pendingUrl: "https://new.test/" }], [], NOW)!;
		assert.equal(both.tabs[0].url, "https://new.test/");
	});

	test("nothing to note: no step", () => {
		assert.equal(closeStep([], windows(), NOW), null);
		assert.equal(closeStep([{ index: 0 }], windows(), NOW), null);
	});

	test("the same tab twice is noted once", () => {
		const [t] = tabsOf([11]);
		assert.equal(closeStep([t, t], windows(), NOW)!.tabs.length, 1);
	});

	test("wholeWindows leaves out a window with no tabs listed", () => {
		assert.deepEqual(wholeWindows(new Set([1]), [{ id: 9, tabs: [] }, { id: 8 }]), []);
	});
});

describe("closes that join", () => {
	test("a tab noted before is not noted again; a step with nothing new adds nothing", () => {
		const r = record([11], [11, 13]);
		assert.deepEqual(r.steps.map((s) => s.tabs.map((t) => t.id)), [[11], [13]]);
		assert.equal(record([11], [11]).steps.length, 1);
		assert.equal(closedText(record([11], [11])), "Closed 1 tab");
	});
});

describe("the notice's text", () => {
	test("tabs", () => {
		assert.equal(closedText(record([11])), "Closed 1 tab");
		assert.equal(closedText(record([11, 12, 13])), "Closed 3 tabs");
	});
	test("whole windows", () => {
		assert.equal(closedText(record([20, 21])), "Closed a window with 2 tabs");
		assert.equal(closedText(record([30])), "Closed a window with 1 tab");
		assert.equal(closedText(record([20, 21, 30])), "Closed 2 windows with 3 tabs");
	});
	test("a window and loose tabs: the tabs are counted", () => {
		assert.equal(closedText(record([20, 21, 11])), "Closed 3 tabs");
	});
	test("closes that joined add up", () => {
		const r = record([11], [12], [20, 21]);
		assert.deepEqual(closedCounts(r), { tabs: 4, windows: 1 });
		assert.equal(closedText(r), "Closed 4 tabs");
	});
	test("what could not come back", () => {
		assert.equal(notReopenedText(3, 0), "");
		assert.equal(notReopenedText(1, 1), "Could not open the tab again");
		assert.equal(notReopenedText(3, 3), "Could not open the tabs again");
		assert.equal(notReopenedText(3, 1), "1 tab could not be opened again");
		assert.equal(notReopenedText(3, 2), "2 tabs could not be opened again");
	});
});

describe("how tabs are closed", () => {
	test("a window whose tabs all go closes as a window, the rest tab by tab", () => {
		assert.deepEqual(closePlan([20, 11, 21, 13], windows()), { windows: [2], tabs: [13, 11] });
	});
	test("some tabs of a window: tab by tab, from the right, each once", () => {
		assert.deepEqual(closePlan([11, 13, 11], windows()), { windows: [], tabs: [13, 11] });
		assert.deepEqual(closePlan([21, 10, 14, 99, 12], windows()), { windows: [], tabs: [14, 12, 10, 21, 99] });
	});
	test("a tab the list does not know still closes", () => {
		assert.deepEqual(closePlan([99], windows()), { windows: [], tabs: [99] });
	});
});

describe("finding the closed tabs in the browser's list", () => {
	const sec = (ms : number) => Math.floor(ms / 1000);

	test("tabs by address, the newest close first", () => {
		const r = record([11, 13]);
		const recent : RecentLike[] = [
			{ lastModified: sec(NOW), tab: { sessionId: "s2", url: "https://d.test/", index: 2 } },
			{ lastModified: sec(NOW), tab: { sessionId: "s1", url: "https://b.test/", index: 1 } },
			{ lastModified: sec(NOW - 60000), tab: { sessionId: "old", url: "https://b.test/", index: 1 } },
		];
		const m = matchRecent(r, recent);
		assert.deepEqual(m.sessionIds, ["s2", "s1"]);
		assert.deepEqual(m.rest.steps, []);
		assert.deepEqual(m.covers.map((c) => c.map((t) => t.url)), [["https://d.test/"], ["https://b.test/"]]);
	});

	test("an entry from before the close is not taken (Chrome counts seconds, Firefox ms)", () => {
		const r = record([11]);
		for (const lastModified of [sec(NOW - 60000), NOW - 60000]) {
			const m = matchRecent(r, [{ lastModified, tab: { sessionId: "old", url: "https://b.test/" } }]);
			assert.deepEqual(m.sessionIds, []);
			assert.equal(m.rest.steps[0].tabs.length, 1);
		}
		assert.deepEqual(matchRecent(r, [{ lastModified: NOW + 5, tab: { sessionId: "ff", url: "https://b.test/" } }]).sessionIds, ["ff"]);
		// no time given: taken
		assert.deepEqual(matchRecent(r, [{ tab: { sessionId: "x", url: "https://b.test/" } }]).sessionIds, ["x"]);
	});

	test("a whole window is a window entry with the same addresses in order", () => {
		const r = record([20, 21]);
		const recent : RecentLike[] = [
			{ lastModified: sec(NOW), window: { sessionId: "other", tabs: [{ url: "https://y.test/" }, { url: "https://x.test/" }] } },
			{ lastModified: sec(NOW), window: { sessionId: "w", tabs: [{ url: "https://x.test/" }, { url: "https://y.test/" }] } },
		];
		const m = matchRecent(r, recent);
		assert.deepEqual(m.sessionIds, ["w"]);
		assert.equal(m.covers[0].length, 2);
		assert.deepEqual(m.rest.steps, []);
	});

	test("a window with one tab may be listed as that tab", () => {
		const w : OpenWindowLike[] = [{ id: 4, tabs: [{ id: 40, url: "https://solo.test/", windowId: 4, index: 0, active: true }] }];
		const r = joinClose(null, closeStep(w[0].tabs!, w, NOW)!);
		assert.deepEqual(matchRecent(r, [{ tab: { sessionId: "t", url: "https://solo.test/" } }]).sessionIds, ["t"]);
	});

	test("private tabs and windows are never looked up: they come back by address", () => {
		const r = record([30]);
		const m = matchRecent(r, [{ tab: { sessionId: "t", url: "https://p.test/" } }, { window: { sessionId: "w", tabs: [{ url: "https://p.test/" }] } }]);
		assert.deepEqual(m.sessionIds, []);
		assert.equal(m.rest.steps[0].windows.length, 1);
	});

	test("the same address twice: the entry at the same place first, each entry once", () => {
		const w : OpenWindowLike[] = [{ id: 1, tabs: [0, 1, 2, 3].map((index) => ({ id: index, url: index === 3 ? "https://z.test/" : "https://same.test/", windowId: 1, index })) }];
		const r = joinClose(null, closeStep([w[0].tabs![0], w[0].tabs![2]], w, NOW)!);
		const m = matchRecent(r, [
			{ tab: { sessionId: "second", url: "https://same.test/", index: 2 } },
			{ tab: { sessionId: "first", url: "https://same.test/", index: 0 } },
		]);
		assert.deepEqual(m.sessionIds, ["second", "first"]);
		assert.deepEqual(m.covers.map((c) => c[0].index), [2, 0]);
		// the list in the other order: still each by its place
		const back = matchRecent(r, [
			{ tab: { sessionId: "first", url: "https://same.test/", index: 0 } },
			{ tab: { sessionId: "second", url: "https://same.test/", index: 2 } },
		]);
		assert.deepEqual(back.covers.map((c) => [c[0].index, back.sessionIds[back.covers.indexOf(c)]]), [[0, "first"], [2, "second"]]);
		// no entry at its place: that one comes back by address, no guess
		const odd = matchRecent(r, [
			{ tab: { sessionId: "first", url: "https://same.test/", index: 0 } },
			{ tab: { sessionId: "moved", url: "https://same.test/", index: 1 } },
		]);
		assert.deepEqual(odd.sessionIds, ["first"]);
		assert.deepEqual(odd.rest.steps.map((s) => s.tabs.map((t) => t.index)), [[2]]);
	});

	test("the same address at the same place in two windows: only entries that name the window, else by address", () => {
		const w : OpenWindowLike[] = [1, 2].map((id) => ({ id, tabs: [0, 1].map((index) => ({ id: id * 10 + index, url: index === 1 ? "https://same.test/" : "https://other" + id + ".test/", windowId: id, index })) }));
		const r = joinClose(null, closeStep([w[0].tabs![1], w[1].tabs![1]], w, NOW)!);
		// Chrome: no window named, the two cannot be told apart
		const chrome = matchRecent(r, [
			{ tab: { sessionId: "c2", url: "https://same.test/", index: 1, windowId: 0 } },
			{ tab: { sessionId: "c1", url: "https://same.test/", index: 1, windowId: 0 } },
		]);
		assert.deepEqual(chrome.sessionIds, []);
		assert.deepEqual(chrome.rest.steps[0].tabs.map((t) => t.windowId), [1, 2]);
		// Firefox: each by its window
		const firefox = matchRecent(r, [
			{ tab: { sessionId: "f2", url: "https://same.test/", index: 1, windowId: 2 } },
			{ tab: { sessionId: "f1", url: "https://same.test/", index: 1, windowId: 1 } },
		]);
		assert.deepEqual(firefox.covers.map((c, i) => [c[0].windowId, firefox.sessionIds[i]]).sort(), [[1, "f1"], [2, "f2"]]);
	});

	test("a tab with the same address closed later, by other means, is not taken for this close", () => {
		const r = record([11]);
		const recent : RecentLike[] = [
			{ lastModified: sec(NOW + 6000), tab: { sessionId: "later", url: "https://b.test/" } },
			{ lastModified: sec(NOW), tab: { sessionId: "ours", url: "https://b.test/" } },
		];
		assert.deepEqual(matchRecent(r, recent).sessionIds, ["ours"]);
		const w = record([20, 21]);
		const windows : RecentLike[] = [
			{ lastModified: NOW + 7000, window: { sessionId: "later", tabs: [{ url: "https://x.test/" }, { url: "https://y.test/" }] } },
			{ lastModified: NOW + 50, window: { sessionId: "ours", tabs: [{ url: "https://x.test/" }, { url: "https://y.test/" }] } },
		];
		assert.deepEqual(matchRecent(w, windows).sessionIds, ["ours"]);
	});

	test("a tab entry from another window is not taken, where the browser says which", () => {
		const r = record([11]);
		assert.deepEqual(matchRecent(r, [{ tab: { sessionId: "elsewhere", url: "https://b.test/", windowId: 2 } }]).sessionIds, []);
		assert.deepEqual(matchRecent(r, [{ tab: { sessionId: "here", url: "https://b.test/", windowId: 1 } }]).sessionIds, ["here"]);
		// Chrome: no window given (0)
		assert.deepEqual(matchRecent(r, [{ tab: { sessionId: "chrome", url: "https://b.test/", windowId: 0 } }]).sessionIds, ["chrome"]);
	});

	test("what the list does not have is left for the address way", () => {
		const r = record([11, 13], [20, 21]);
		const m = matchRecent(r, [{ tab: { sessionId: "s", url: "https://d.test/" } }]);
		assert.deepEqual(m.sessionIds, ["s"]);
		assert.deepEqual(m.rest.steps.map((s) => s.tabs.map((t) => t.url)), [["https://b.test/"], ["https://x.test/", "https://y.test/"]]);
		assert.deepEqual(m.rest.steps.map((s) => s.windows.map((w) => w.id)), [[], [2]]);
	});
});

// a fake browser: window 1 with the tabs that stayed open
function fake(options : { recent? : RecentLike[], failRestore? : string[], failCreate? : string[], sessions? : boolean, open? : { id : number, activeTabId? : number }[] } = {}) {
	const calls : unknown[][] = [];
	let nextId = 100;
	const api : CloseUndoBrowser = {
		firefox: false,
		openWindows: async () => options.open ?? [{ id: 1, activeTabId: 14 }],
		createTab: async (data) => {
			calls.push(["createTab", data]);
			if (options.failCreate?.includes(data.url || "")) throw new Error("refused");
			return { id: nextId++, windowId: data.windowId };
		},
		createWindow: async (data) => {
			calls.push(["createWindow", data]);
			if (options.failCreate?.includes(data.url || "")) throw new Error("refused");
			return { id: 50, tabId: nextId++ };
		},
		updateTab: async (tabId, data) => { calls.push(["updateTab", tabId, data]); },
		moveTab: async (tabId, windowId, index) => { calls.push(["moveTab", tabId, windowId, index]); },
		setWindowState: async (windowId, state) => { calls.push(["setWindowState", windowId, state]); },
		placeWindow: async (windowId, place) => { calls.push(["placeWindow", windowId, place]); },
	};
	if (options.sessions !== false && options.recent) {
		api.recentlyClosed = async () => options.recent!;
		api.restore = async (sessionId) => {
			calls.push(["restore", sessionId]);
			if (options.failRestore?.includes(sessionId)) throw new Error("gone");
			// a window entry ("w..."): a new window
			if (sessionId.startsWith("w")) return { window: { id: 60 } };
			return { tab: { id: nextId++, windowId: 1 } };
		};
	}
	return { api, calls };
}

describe("the Undo", () => {
	test("without the permission: by address, in the background, the active tab stays", async () => {
		const { api, calls } = fake();
		const result = await undoClose(record([11, 13]), api);
		assert.deepEqual(result, { total: 2, restored: 0, reopened: 2, failed: 0 });
		assert.deepEqual(calls, [
			["createTab", { windowId: 1, index: 1, url: "https://b.test/", pinned: false, active: false }],
			["createTab", { windowId: 1, index: 3, url: "https://d.test/", pinned: false, active: false }],
			["updateTab", 14, { active: true }],
		]);
	});

	test("a tab closed while active is the active one again", async () => {
		const { api, calls } = fake();
		await undoClose(record([12]), api);
		assert.deepEqual(calls.at(-1), ["updateTab", 100, { active: true }]);
	});

	test("with the permission: through the browser's list", async () => {
		const { api, calls } = fake({ recent: [
			{ tab: { sessionId: "s2", url: "https://d.test/", index: 2 } },
			{ tab: { sessionId: "s1", url: "https://b.test/", index: 1 } },
		] });
		const result = await undoClose(record([11, 13]), api);
		assert.deepEqual(result, { total: 2, restored: 2, reopened: 0, failed: 0 });
		assert.deepEqual(calls, [["restore", "s2"], ["restore", "s1"], ["updateTab", 14, { active: true }]]);
	});

	test("what the list lacks, and what it fails to restore, comes back by address", async () => {
		const { api, calls } = fake({ failRestore: ["s1"], recent: [
			{ tab: { sessionId: "s1", url: "https://b.test/", index: 1 } },
		] });
		const result = await undoClose(record([11, 13]), api);
		assert.deepEqual(result, { total: 2, restored: 0, reopened: 2, failed: 0 });
		assert.deepEqual(calls.filter((c) => c[0] === "createTab").map((c) => (c[1] as { url : string }).url).sort(), ["https://b.test/", "https://d.test/"]);
	});

	test("joined closes, the newer one fails to restore, the older one is not in the list: still newest first", async () => {
		// a b c d e: b closed, then d; both by address, d first
		const { api, calls } = fake({ failRestore: ["sd"], recent: [{ tab: { sessionId: "sd", url: "https://d.test/" } }] });
		const result = await undoClose(record([11], [13]), api);
		assert.deepEqual(result, { total: 2, restored: 0, reopened: 2, failed: 0 });
		assert.deepEqual(calls.filter((c) => c[0] === "createTab").map((c) => (c[1] as { url : string }).url), ["https://d.test/", "https://b.test/"]);
	});

	test("one close, one tab restored, one failed, one not in the list: the two by address go in from left to right", async () => {
		const { api, calls } = fake({ failRestore: ["sb"], recent: [{ tab: { sessionId: "sb", url: "https://b.test/" } }, { tab: { sessionId: "se", url: "https://e.test/" } }] });
		const result = await undoClose(record([14, 13, 11]), api);
		assert.deepEqual(result, { total: 3, restored: 1, reopened: 2, failed: 0 });
		assert.deepEqual(calls.filter((c) => c[0] === "createTab").map((c) => (c[1] as { index : number }).index), [1, 3]);
	});

	test("the open windows cannot be read: tabs still go back into their windows, none gets a window of its own", async () => {
		const { api, calls } = fake();
		api.openWindows = async () => { throw new Error("no"); };
		await undoClose(record([11], [20, 21]), api);
		assert.deepEqual(calls.map((c) => c[0]), ["createWindow", "createTab", "updateTab", "setWindowState", "createTab"]);
		assert.equal((calls[4][1] as { windowId : number }).windowId, 1);
	});

	test("a closed window by address: a new window where it was, its tabs, its active tab, its state", async () => {
		const { api, calls } = fake();
		const result = await undoClose(record([20, 21]), api);
		assert.deepEqual(result, { total: 2, restored: 0, reopened: 2, failed: 0 });
		assert.deepEqual(calls, [
			["createWindow", { url: "https://x.test/", incognito: false, left: 100, top: 0, width: 1000, height: 700 }],
			["createTab", { windowId: 50, index: 1, url: "https://y.test/", pinned: false, active: false }],
			["updateTab", 101, { active: true }],
			["setWindowState", 50, "maximized"],
		]);
	});

	test("a place the browser refuses (off the screens by now): the window opens where the browser puts it", async () => {
		const { api, calls } = fake();
		const create = api.createWindow;
		api.createWindow = async (data) => {
			if (data.left !== undefined) {
				calls.push(["refused", data.left]);
				throw new Error("Invalid value for bounds.");
			}
			return create(data);
		};
		const result = await undoClose(record([20, 21]), api);
		assert.deepEqual(result, { total: 2, restored: 0, reopened: 2, failed: 0 });
		assert.deepEqual(calls.slice(0, 2), [["refused", 100], ["createWindow", { url: "https://x.test/", incognito: false }]]);
	});

	test("a private window opens private again", async () => {
		const { api, calls } = fake({ recent: [] });
		await undoClose(record([30]), api);
		assert.deepEqual(calls[0], ["createWindow", { url: "https://p.test/", incognito: true, left: undefined, top: undefined, width: undefined, height: undefined }]);
	});

	test("a pinned first tab of a reopened window is pinned again", async () => {
		const w : OpenWindowLike[] = [{ id: 7, tabs: [{ id: 70, url: "https://pin.test/", windowId: 7, index: 0, pinned: true, active: true }] }];
		const { api, calls } = fake();
		await undoClose(joinClose(null, closeStep(w[0].tabs!, w, NOW)!), api);
		assert.deepEqual(calls[1], ["updateTab", 100, { pinned: true }]);
	});

	test("a tab that cannot be opened is counted, the rest still come back", async () => {
		const { api } = fake({ failCreate: ["https://b.test/"] });
		assert.deepEqual(await undoClose(record([11, 13]), api), { total: 2, restored: 0, reopened: 1, failed: 1 });
		const all = fake({ failCreate: ["https://x.test/"] });
		assert.deepEqual(await undoClose(record([20, 21]), all.api), { total: 2, restored: 0, reopened: 0, failed: 2 });
	});

	test("closes that joined come back newest first", async () => {
		const { api, calls } = fake();
		await undoClose(record([11], [14]), api);
		assert.deepEqual(calls.filter((c) => c[0] === "createTab").map((c) => (c[1] as { url : string }).url), ["https://e.test/", "https://b.test/"]);
	});

	test("tabs of a window closed since by other means open in a new window", async () => {
		const { api, calls } = fake({ open: [{ id: 2 }] });
		await undoClose(record([11, 13]), api);
		assert.deepEqual(calls.map((c) => c[0]), ["createWindow", "createTab"]);
		assert.deepEqual(calls[1][1], { windowId: 50, index: 3, url: "https://d.test/", pinned: false, active: false });
	});

	test("Firefox: a page it refuses to open comes back as a new tab", async () => {
		const w : OpenWindowLike[] = [{ id: 1, tabs: [{ id: 1, url: "about:config", windowId: 1, index: 0 }, { id: 2, url: "https://ok.test/", windowId: 1, index: 1 }, { id: 3, url: "https://stay.test/", windowId: 1, index: 2 }] }];
		const r = joinClose(null, closeStep(w[0].tabs!.slice(0, 2), w, NOW)!);
		for (const firefox of [true, false]) {
			const { api, calls } = fake();
			api.firefox = firefox;
			await undoClose(r, api);
			assert.deepEqual(calls.filter((c) => c[0] === "createTab").map((c) => (c[1] as { url? : string }).url), [firefox ? undefined : "about:config", "https://ok.test/"]);
		}
	});

	// A B C: B closed, then A and C (the window closes with them); both
	// notices joined. One window comes back, A B C, B active as before.
	test("a tab from a window that a later close shut comes back into that window", async () => {
		const tab = (id : number, url : string, index : number, active = false) => ({ id, url: "https://" + url + ".test/", windowId: 9, index, active });
		const w1 : OpenWindowLike[] = [{ id: 9, tabs: [tab(1, "a", 0), tab(2, "b", 1, true), tab(3, "c", 2)] }];
		const w2 : OpenWindowLike[] = [{ id: 9, tabs: [tab(1, "a", 0), tab(3, "c", 1, true)] }];
		const r = joinClose(joinClose(null, closeStep([w1[0].tabs![1]], w1, NOW)!), closeStep(w2[0].tabs!, w2, NOW + 1000)!);
		const { api, calls } = fake({ open: [] });
		const result = await undoClose(r, api);
		assert.deepEqual(result, { total: 3, restored: 0, reopened: 3, failed: 0 });
		assert.deepEqual(calls.map((c) => c[0]), ["createWindow", "createTab", "updateTab", "createTab", "updateTab"]);
		assert.deepEqual(calls[3][1], { windowId: 50, index: 1, url: "https://b.test/", pinned: false, active: false });
		assert.deepEqual(calls.at(-1), ["updateTab", 102, { active: true }]);
	});

	test("the same with the list: the window comes back through it, the tab by address goes into it", async () => {
		const tab = (id : number, url : string, index : number) => ({ id, url: "https://" + url + ".test/", windowId: 9, index });
		const w1 : OpenWindowLike[] = [{ id: 9, tabs: [tab(1, "a", 0), tab(2, "b", 1), tab(3, "c", 2)] }];
		const w2 : OpenWindowLike[] = [{ id: 9, tabs: [tab(1, "a", 0), tab(3, "c", 1)] }];
		const r = joinClose(joinClose(null, closeStep([w1[0].tabs![1]], w1, NOW)!), closeStep(w2[0].tabs!, w2, NOW + 1000)!);
		const { api, calls } = fake({ open: [], recent: [{ window: { sessionId: "w9", tabs: [{ url: "https://a.test/" }, { url: "https://c.test/" }] } }] });
		await undoClose(r, api);
		assert.deepEqual(calls, [["restore", "w9"], ["createTab", { windowId: 60, index: 1, url: "https://b.test/", pinned: false, active: false }]]);
	});

	// a b c d e: b closed, then d (at 2 by then). Each close is taken back
	// on its own, the newer first: d by address at 2, then b through the list.
	test("joined closes, one through the list and one by address: the newer close first", async () => {
		const after = windows();
		after[0].tabs = after[0].tabs!.filter((t) => t.id !== 11).map((t, index) => ({ ...t, index }));
		const r = joinClose(joinClose(null, step([11])), closeStep(after[0].tabs.filter((t) => t.id === 13), after, NOW + 1000)!);
		const { api, calls } = fake({ recent: [{ tab: { sessionId: "sb", url: "https://b.test/", index: 1 } }] });
		const result = await undoClose(r, api);
		assert.deepEqual(result, { total: 2, restored: 1, reopened: 1, failed: 0 });
		assert.deepEqual(calls.slice(0, 2), [
			["createTab", { windowId: 1, index: 2, url: "https://d.test/", pinned: false, active: false }],
			["restore", "sb"],
		]);
		assert.equal(calls.filter((c) => c[0] === "moveTab").length, 0);
	});

	test("one close back both ways: its tabs are moved to their old places, left to right", async () => {
		const { api, calls } = fake({ recent: [{ tab: { sessionId: "sb", url: "https://b.test/" } }] });
		await undoClose(record([11, 13]), api);
		assert.deepEqual(calls.map((c) => c[0]), ["restore", "createTab", "moveTab", "moveTab", "updateTab"]);
		assert.deepEqual(calls.filter((c) => c[0] === "moveTab").map((c) => c.slice(2)), [[1, 1], [1, 3]]);
	});
});

describe("the Undo, odd cases", () => {
	test("a window noted as closing whole that stayed open (a tab came in): its tabs go back into it, no copy", async () => {
		const { api, calls } = fake({ open: [{ id: 1 }, { id: 2 }] });
		await undoClose(record([20, 21]), api);
		assert.deepEqual(calls.map((c) => c[0]), ["createTab", "createTab", "updateTab"]);
		assert.deepEqual(calls.slice(0, 2).map((c) => [(c[1] as { windowId : number }).windowId, (c[1] as { index : number }).index]), [[2, 0], [2, 1]]);
	});

	test("a window of one tab that comes back through the list as a tab gets its place and state", async () => {
		const w : OpenWindowLike[] = [{ id: 7, left: 1900, top: 10, width: 700, height: 500, state: "maximized", tabs: [{ id: 70, url: "https://solo.test/", windowId: 7, index: 0, active: true }] }];
		const { api, calls } = fake({ open: [{ id: 1 }], recent: [{ tab: { sessionId: "t", url: "https://solo.test/" } }] });
		await undoClose(joinClose(null, closeStep(w[0].tabs!, w, NOW)!), api);
		assert.deepEqual(calls, [["restore", "t"], ["placeWindow", 1, { left: 1900, top: 10, width: 700, height: 500 }], ["setWindowState", 1, "maximized"]]);
	});

	test("tabs whose window is gone come back through the list into one window", async () => {
		// b and d of window 1 closed; window 1 closed since by other means
		const { api, calls } = fake({ open: [{ id: 2 }], recent: [{ tab: { sessionId: "sd", url: "https://d.test/" } }, { tab: { sessionId: "sb", url: "https://b.test/" } }] });
		let n = 0;
		api.restore = async (sessionId) => { calls.push(["restore", sessionId]); n++; return { tab: { id: 200 + n, windowId: 80 + n } }; };
		await undoClose(record([11, 13]), api);
		// the first lands in window 81, which stands for window 1; the second is moved there
		assert.deepEqual(calls.filter((c) => c[0] === "moveTab").map((c) => c.slice(1)), [[202, 81, 1], [201, 81, 3]]);
	});
});

describe("closes kept for the next page", () => {
	test("only those that would still show, in order; one record or junk is read too", () => {
		const r = record([11]);
		const list = [{ record: r, until: NOW - 1 }, { record: r, until: NOW + 100 }, { record: { steps: [] }, until: NOW + 100 }, null, { until: NOW + 100 }];
		assert.equal(livePending(list, NOW).length, 1);
		assert.equal(livePending({ record: r, until: NOW + 5 }, NOW).length, 1);
		assert.deepEqual(livePending(undefined, NOW), []);
		assert.deepEqual(livePending("x", NOW), []);
	});
});

describe("the permission question", () => {
	test("asked once, and only while not granted", () => {
		assert.equal(asksForSessions(false, false), true);
		assert.equal(asksForSessions(false, true), false);
		assert.equal(asksForSessions(true, false), false);
		assert.equal(asksForSessions(true, true), false);
	});
});
