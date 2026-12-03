"use strict";

// "Limit Tabs Per Window" (src/helpers/tabLimit.ts) against a fake browser.
// The report behind it: a user with the limit at 20 and about 94 tabs sorted
// into windows found every tab in a window of its own after the browser
// restored his windows. The limit counted the focused window instead of the
// new tab's own, and it treated every tab the browser brought back as a new
// one; all those checks ran at once, each saw the full window and moved its
// tab out.
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { tabLimiter, WINDOW_ARRIVAL_MS, STARTUP_MS } from "../src/helpers/tabLimit.ts";
import type { TabLimitApi, LimitTab } from "../src/helpers/tabLimit.ts";

// A fake browser: windows with their tab ids, a clock, and API calls that
// each take a turn of the event loop (so checks that run at once interleave
// the way they do in the worker).
function fakeBrowser(opts : { limit : number, sessionStart? : number, failMove? : number[], failReport? : boolean, whileCounting? : () => void, gate? : () => Promise<void> | undefined }) {
	let clock = 1_000_000;
	let nextId = 1;
	const windows = new Map<number, number[]>();
	const moved : number[] = [];
	const asked : string[] = [];
	// windows Tab Manager itself is putting tabs into (background/limitHold.ts)
	const held = new Set<number>();
	const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
	const windowOf = (tabId : number) => [...windows.entries()].find(([, tabs]) => tabs.includes(tabId))?.[0];
	const api : TabLimitApi = {
		now: () => clock,
		// `gate`: a call that takes long (the queue waits behind it)
		async limit() { asked.push("limit"); await turn(); await opts.gate?.(); return opts.limit; },
		async sessionStart() { await turn(); return opts.sessionStart ?? 0; },
		async tab(tabId) {
			asked.push("tab");
			await turn();
			const windowId = windowOf(tabId);
			return windowId === undefined ? undefined : { id: tabId, windowId };
		},
		// counted when asked; `whileCounting` runs before the answer is back
		async count(windowId) {
			asked.push("count");
			const tabs = (windows.get(windowId) || []).length;
			opts.whileCounting?.();
			await turn();
			return tabs;
		},
		held: (windowId) => held.has(windowId),
		failed: () => { if (opts.failReport) throw new Error("the log is gone"); },
		// the tab into a new window of its own, as the browser does it: the
		// worker hears of the new window, no tab is created
		async moveOut(tab : LimitTab) {
			await turn();
			if (opts.failMove && opts.failMove.includes(tab.id!)) throw new Error("refused");
			const from = windowOf(tab.id!);
			if (from === undefined) throw new Error("no such tab");
			windows.set(from, windows.get(from)!.filter((id) => id !== tab.id));
			const created = nextId++;
			windows.set(created, [tab.id!]);
			moved.push(tab.id!);
			limiter.windowCreated(created);
			await turn();
		}
	};
	const limiter = tabLimiter(api);
	return {
		limiter, moved, asked,
		advance(ms : number) { clock += ms; },
		// a window that has been open for a long time: the worker never saw it created
		oldWindow(tabs : number) : number {
			const id = nextId++;
			windows.set(id, Array.from({ length: tabs }, () => nextId++));
			return id;
		},
		// the browser opens a window (the worker hears of it), still empty
		openWindow() : number {
			const id = nextId++;
			windows.set(id, []);
			limiter.windowCreated(id);
			return id;
		},
		// a window the browser has opened and not told the worker about yet
		silentWindow() : number {
			const id = nextId++;
			windows.set(id, []);
			return id;
		},
		// ... and now it tells
		announce(windowId : number) { limiter.windowCreated(windowId); },
		// one turn of the event loop, as between two events from the browser
		turn,
		moveTab(tabId : number, toWindow : number) {
			for (const [id, tabs] of windows) windows.set(id, tabs.filter((t) => t !== tabId));
			windows.get(toWindow)!.push(tabId);
		},
		hold(windowId : number) { held.add(windowId); },
		release(windowId : number) { held.delete(windowId); },
		// a tab appears in a window; resolves when the limit has dealt with it
		newTab(windowId : number) : Promise<void> {
			const id = nextId++;
			windows.get(windowId)!.push(id);
			return limiter.tabCreated({ id, windowId });
		},
		closeTab(tabId : number) {
			for (const [id, tabs] of windows) windows.set(id, tabs.filter((t) => t !== tabId));
		},
		tabsOf(windowId : number) : number[] { return windows.get(windowId) || []; },
		// tabs per window, biggest first
		sizes() : number[] { return [...windows.values()].map((t) => t.length).filter((n) => n > 0).sort((a, b) => b - a); }
	};
}

const LONG = WINDOW_ARRIVAL_MS + STARTUP_MS + 60_000;

describe("tab limit: a new tab in a window that is over the limit", () => {
	test("moves into a window of its own", async () => {
		const f = fakeBrowser({ limit: 5 });
		const w = f.oldWindow(5);
		await f.newTab(w);
		assert.deepEqual(f.sizes(), [5, 1]);
	});

	test("stays when the window is at the limit with it", async () => {
		const f = fakeBrowser({ limit: 5 });
		const w = f.oldWindow(4);
		await f.newTab(w);
		assert.deepEqual(f.sizes(), [5]);
	});

	test("limit 0 is off: nothing moves and the browser is not asked about tabs", async () => {
		const f = fakeBrowser({ limit: 0 });
		const w = f.oldWindow(60);
		await f.newTab(w);
		assert.deepEqual(f.sizes(), [61]);
		assert.deepEqual(f.asked.filter((a) => a !== "limit"), []);
	});
});

describe("tab limit: which window is counted", () => {
	test("the new tab's own window, not a bigger one next to it", async () => {
		const f = fakeBrowser({ limit: 20 });
		// 21 tabs by sorting tabs into it by hand, which the limit does not stop
		const big = f.oldWindow(21);
		const small = f.oldWindow(4);
		await f.newTab(small);
		assert.deepEqual(f.sizes(), [21, 5]);
		await f.newTab(big);
		assert.deepEqual(f.sizes(), [21, 5, 1]);
	});

	test("a tab the user moves elsewhere while its window is being counted is left where they put it", async () => {
		let move = () => {};
		const f = fakeBrowser({ limit: 5, whileCounting: () => move() });
		const full = f.oldWindow(5);
		const chosen = f.oldWindow(5);
		const done = f.newTab(full);
		const tab = f.tabsOf(full).at(-1)!;
		move = () => { move = () => {}; f.moveTab(tab, chosen); };
		await done;
		// not pulled out of the window it was dragged to, full as that one is
		assert.deepEqual(f.sizes(), [6, 5]);
		assert.deepEqual(f.moved, []);
	});

	test("the window the tab is in by then, when it was moved meanwhile", async () => {
		const f = fakeBrowser({ limit: 5 });
		const full = f.oldWindow(5);
		const roomy = f.oldWindow(2);
		const done = f.newTab(full);
		// moved over before the check gets to it
		const tab = f.tabsOf(full).at(-1)!;
		f.closeTab(tab);
		f.tabsOf(roomy).push(tab);
		await done;
		assert.deepEqual(f.sizes(), [5, 3]);
	});
});

describe("tab limit: tabs the browser brings back", () => {
	test("a reopened window with more tabs than the limit stays whole", async () => {
		const f = fakeBrowser({ limit: 5 });
		f.oldWindow(3);
		f.advance(LONG);
		const w = f.openWindow();
		await Promise.all(Array.from({ length: 7 }, () => f.newTab(w)));
		assert.deepEqual(f.sizes(), [7, 3]);
		assert.deepEqual(f.moved, []);
	});

	test("the user's case: 94 tabs in six windows restored at once, limit 20", async () => {
		const f = fakeBrowser({ limit: 20 });
		f.advance(LONG);
		const arriving : Promise<void>[] = [];
		for (const tabs of [21, 20, 18, 15, 12, 8]) {
			const w = f.openWindow();
			for (let i = 0; i < tabs; i++) arriving.push(f.newTab(w));
		}
		await Promise.all(arriving);
		assert.deepEqual(f.sizes(), [21, 20, 18, 15, 12, 8]);
	});

	test("the tabs are reported before their window (the order is the browser's): it stays whole", async () => {
		const f = fakeBrowser({ limit: 5 });
		f.advance(LONG);
		const w = f.silentWindow();
		const arriving = Array.from({ length: 7 }, () => f.newTab(w));
		// the window event is its own turn of the event loop: by then the
		// first tab's check is under way (it has asked for the limit)
		await f.turn();
		assert.deepEqual(f.asked, ["limit"]);
		f.announce(w);
		await Promise.all(arriving);
		assert.deepEqual(f.sizes(), [7]);
		assert.deepEqual(f.moved, []);
	});

	test("the window is reported only while its first tab's window is being counted: it stays whole", async () => {
		let report = () => {};
		const f = fakeBrowser({ limit: 5, whileCounting: () => report() });
		f.advance(LONG);
		const w = f.silentWindow();
		report = () => { report = () => {}; f.announce(w); };
		await Promise.all(Array.from({ length: 7 }, () => f.newTab(w)));
		assert.deepEqual(f.sizes(), [7]);
		assert.deepEqual(f.moved, []);
	});

	test("tabs that wait long for their turn keep what their window was reported with", async () => {
		// the first check hangs on a slow call, the restored tabs queue up behind it
		let letGo = () => {};
		let hung = false;
		const f = fakeBrowser({ limit: 5, gate: () => {
			if (hung) return undefined;
			hung = true;
			return new Promise<void>((resolve) => { letGo = resolve; });
		} });
		f.advance(LONG);
		const old = f.oldWindow(3);
		const first = f.newTab(old);
		const w = f.silentWindow();
		const arriving = Array.from({ length: 7 }, () => f.newTab(w));
		while (!hung) await f.turn();
		f.announce(w);
		// much later another window opens (the limiter tidies up then), and
		// only after that the queue moves on
		f.advance(WINDOW_ARRIVAL_MS * 4);
		f.openWindow();
		letGo();
		await Promise.all([first, ...arriving]);
		assert.deepEqual(f.sizes(), [7, 4]);
		assert.deepEqual(f.moved, []);
	});

	test("a new window is not left alone for good because tabs keep coming", async () => {
		const f = fakeBrowser({ limit: 5 });
		f.advance(LONG);
		const w = f.openWindow();
		for (let i = 0; i < 8; i++) {
			f.advance(WINDOW_ARRIVAL_MS - 100);
			await f.newTab(w);
		}
		// the first arrived with the window; of the next seven, three were over
		assert.deepEqual(f.sizes(), [5, 1, 1, 1]);
	});

	test("once the window has settled, a new tab over the limit moves out again", async () => {
		const f = fakeBrowser({ limit: 5 });
		f.advance(LONG);
		const w = f.openWindow();
		await Promise.all(Array.from({ length: 7 }, () => f.newTab(w)));
		f.advance(WINDOW_ARRIVAL_MS + 1);
		await f.newTab(w);
		assert.deepEqual(f.sizes(), [7, 1]);
	});

	test("browser start: tabs in windows the worker never saw open stay", async () => {
		const f = fakeBrowser({ limit: 5, sessionStart: 1_000_000 });
		const w = f.oldWindow(0);
		f.advance(STARTUP_MS - 100);
		await Promise.all(Array.from({ length: 7 }, () => f.newTab(w)));
		assert.deepEqual(f.sizes(), [7]);
	});

	test("after the browser start is over, the limit applies", async () => {
		const f = fakeBrowser({ limit: 5, sessionStart: 1_000_000 });
		const w = f.oldWindow(5);
		f.advance(STARTUP_MS + 1);
		await f.newTab(w);
		assert.deepEqual(f.sizes(), [5, 1]);
	});
});

describe("tab limit: tabs that Tab Manager itself puts into a window", () => {
	test("a saved window opening tab by tab stays whole, however long it takes", async () => {
		const f = fakeBrowser({ limit: 5 });
		f.advance(LONG);
		const w = f.openWindow();
		// the window is made, placed and maximized first: longer than a window "arrives"
		f.advance(WINDOW_ARRIVAL_MS * 3);
		f.hold(w);
		for (let i = 0; i < 12; i++) {
			f.advance(WINDOW_ARRIVAL_MS * 2);
			await f.newTab(w);
		}
		f.release(w);
		assert.deepEqual(f.sizes(), [12]);
		assert.deepEqual(f.moved, []);
	});

	test("saved tabs dropped into an open window stay there, over the limit or not", async () => {
		const f = fakeBrowser({ limit: 5 });
		const w = f.oldWindow(4);
		f.hold(w);
		await Promise.all(Array.from({ length: 6 }, () => f.newTab(w)));
		f.release(w);
		assert.deepEqual(f.sizes(), [10]);
	});

	test("a tab whose event comes a moment after the window was let go still counts as put there", async () => {
		const f = fakeBrowser({ limit: 5 });
		const w = f.oldWindow(5);
		f.hold(w);
		await f.newTab(w);
		f.release(w);
		f.advance(WINDOW_ARRIVAL_MS - 100);
		await f.newTab(w);
		assert.deepEqual(f.sizes(), [7]);
	});

	test("after that the limit applies to the window again", async () => {
		const f = fakeBrowser({ limit: 5 });
		const w = f.oldWindow(5);
		f.hold(w);
		await f.newTab(w);
		f.release(w);
		f.advance(WINDOW_ARRIVAL_MS + 1);
		await f.newTab(w);
		assert.deepEqual(f.sizes(), [6, 1]);
	});

	test("a tab waiting for its turn when its window gets held is left alone", async () => {
		const f = fakeBrowser({ limit: 5 });
		const w = f.oldWindow(5);
		const done = f.newTab(w);
		f.hold(w);
		await done;
		assert.deepEqual(f.sizes(), [6]);
	});
});

describe("tab limit: many new tabs at once in a window that was already open", () => {
	test("only the tabs over the limit move out", async () => {
		const f = fakeBrowser({ limit: 5 });
		const w = f.oldWindow(3);
		await Promise.all(Array.from({ length: 4 }, () => f.newTab(w)));
		assert.deepEqual(f.sizes(), [5, 1, 1]);
	});
});

describe("tab limit: things that go wrong", () => {
	test("a failure that cannot even be reported does not stop the next tab's check", async () => {
		const f = fakeBrowser({ limit: 5, failMove: [7], failReport: true });
		const w = f.oldWindow(5);
		const first = f.newTab(w);
		const second = f.newTab(w);
		await assert.doesNotReject(first);
		await second;
		assert.deepEqual(f.moved, [8]);
	});

	test("a tab closed before its turn is skipped", async () => {
		const f = fakeBrowser({ limit: 5 });
		const w = f.oldWindow(5);
		const done = f.newTab(w);
		f.closeTab(f.tabsOf(w).at(-1)!);
		await done;
		assert.deepEqual(f.sizes(), [5]);
		assert.deepEqual(f.moved, []);
	});

	test("a move the browser refuses does not stop the next tab's check", async () => {
		const f = fakeBrowser({ limit: 5, failMove: [7] });
		const w = f.oldWindow(5);
		// ids: window 1, tabs 2-6, the next two tabs are 7 and 8
		const first = f.newTab(w);
		const second = f.newTab(w);
		await assert.doesNotReject(first);
		await second;
		assert.deepEqual(f.moved, [8]);
		assert.deepEqual(f.sizes(), [6, 1]);
	});
});
