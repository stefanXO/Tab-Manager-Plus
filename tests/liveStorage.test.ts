"use strict";

// The popup reads the window order, the last-active times and the windows'
// names and colors once, as it opens, and follows storage.onChanged from
// there (src/popup/liveStorage.ts). Before, every window card read its own
// name and color: 117 storage reads to open the popup on 34 windows. What a
// card shows now comes from that one copy, so the copy must follow every
// writer: a rename or a color pick, the worker giving names back after a
// browser restart, another Tab Manager Plus page, a read that an event
// overtook. Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LiveStorage, idMap, idList } from "../src/popup/liveStorage.ts";
import { firstName, givenName } from "../src/popup/windowName.ts";

const KEYS = ["windowAge", "windowLastActive", "windowNames", "windowColors", "sessions"] as const;
type Key = typeof KEYS[number];

// a page: its copy of storage, and what its window cards are given
function page(stored : Record<string, unknown> = {}) {
	const live = new LiveStorage<Key>(KEYS);
	const told : Key[][] = [];
	live.watch((keys) => { told.push(keys); });
	live.take(stored, live.mark());
	told.length = 0;
	return {
		live, told,
		name: (id : number) => idMap<string>(live.get("windowNames")).get(id) || "",
		color: (id : number) => idMap<string>(live.get("windowColors")).get(id) || "default"
	};
}

// storage.local.set as the pages hear of it
function write(pages : { live : LiveStorage<Key> }[], values : Record<string, unknown>) {
	const changes : Record<string, { newValue : unknown }> = {};
	for (const key of Object.keys(values)) changes[key] = { newValue: values[key] };
	for (const p of pages) p.live.onChanged(changes, "local");
}

describe("what the boot read brought", () => {
	test("names and colors by window id, the order as a list", () => {
		const p = page({ windowNames: { "5": "Work", "9": "Music" }, windowColors: { "5": "color3" }, windowAge: [9, 5] });
		assert.equal(p.name(5), "Work");
		assert.equal(p.name(9), "Music");
		assert.equal(p.name(7), "");
		assert.equal(p.color(5), "color3");
		assert.equal(p.color(9), "default");
		assert.deepEqual(idList(p.live.get("windowAge")), [9, 5]);
	});

	test("nothing stored, or something else stored: no names, no order", () => {
		const p = page({ windowNames: "x", windowAge: { a: 1 } });
		assert.equal(p.name(5), "");
		assert.deepEqual(idList(p.live.get("windowAge")), []);
		assert.equal(idMap(undefined).size, 0);
		assert.equal(idMap(null).size, 0);
	});
});

describe("a window is renamed or recolored (WindowOptions, through the worker)", () => {
	test("the new name is the card's at once, with no read", () => {
		const p = page({ windowNames: { "5": "Work" } });
		write([p], { windowNames: { "5": "Work stuff" } });
		assert.equal(p.name(5), "Work stuff");
		assert.deepEqual(p.told, [["windowNames"]]);
	});

	test("every keystroke of a rename is followed, the last one stays", () => {
		const p = page();
		for (const name of ["W", "Wo", "Wor", "Work"]) write([p], { windowNames: { "5": name } });
		assert.equal(p.name(5), "Work");
		assert.equal(p.told.length, 4);
	});

	test("a name taken away falls back to none (the card shows its automatic name)", () => {
		const p = page({ windowNames: { "5": "Work", "9": "Music" } });
		write([p], { windowNames: { "9": "Music" } });
		assert.equal(p.name(5), "");
		assert.equal(p.name(9), "Music");
	});

	test("a color pick changes the color and leaves the name", () => {
		const p = page({ windowNames: { "5": "Work" } });
		write([p], { windowColors: { "5": "color7" } });
		assert.equal(p.color(5), "color7");
		assert.equal(p.name(5), "Work");
		assert.deepEqual(p.told, [["windowColors"]]);
	});

	test("the key removed from storage: no names", () => {
		const p = page({ windowNames: { "5": "Work" } });
		p.live.onChanged({ windowNames: { oldValue: { "5": "Work" } } }, "local");
		assert.equal(p.name(5), "");
	});
});

describe("the worker gives names back after a browser restart", () => {
	test("names and colors move to the new window ids in one write: every card has its own", () => {
		// as stored before the restart, under ids that are gone
		const p = page({ windowNames: { "101": "Alpha", "102": "Beta" }, windowColors: { "101": "color2" } });
		assert.equal(p.name(7), "");
		write([p], { windowNames: { "7": "Alpha", "8": "Beta" }, windowColors: { "7": "color2" }, windowHashes: {}, windowOrphaned: {} });
		assert.equal(p.name(7), "Alpha");
		assert.equal(p.name(8), "Beta");
		assert.equal(p.color(7), "color2");
		assert.equal(p.name(101), "");
		assert.deepEqual(p.told, [["windowNames", "windowColors"]]);
	});

	test("it lands while the popup's boot read is on its way: the read's older answer does not put the old ids back", () => {
		const live = new LiveStorage<Key>(KEYS);
		const mark = live.mark();
		// the read started; the worker's write is heard before its answer comes
		live.onChanged({ windowNames: { newValue: { "7": "Alpha" } } }, "local");
		const taken = live.take({ windowNames: { "101": "Alpha" }, windowColors: { "101": "color2" }, windowAge: [3] }, mark);
		assert.equal(idMap<string>(live.get("windowNames")).get(7), "Alpha");
		assert.equal(idMap<string>(live.get("windowNames")).get(101), undefined);
		// the keys no event named are the read's
		assert.deepEqual(idList(live.get("windowAge")), [3]);
		assert.equal(idMap<string>(live.get("windowColors")).get(101), "color2");
		assert.ok(!taken.includes("windowNames"));
		assert.ok(taken.includes("windowColors"));
	});

	test("it lands between the boot read and the first render's listeners: changedSince names it", () => {
		const live = new LiveStorage<Key>(KEYS);
		live.take({ windowNames: {} }, live.mark());
		// the manager's constructor read `live` here
		const mark = live.mark();
		assert.deepEqual(live.changedSince(mark), []);
		live.onChanged({ windowNames: { newValue: { "7": "Alpha" } }, windowColors: { newValue: { "7": "color2" } } }, "local");
		assert.deepEqual(live.changedSince(mark), ["windowNames", "windowColors"]);
		assert.equal(idMap<string>(live.get("windowNames")).get(7), "Alpha");
	});

	test("a name that waited (the overlap match) arrives a minute later: followed like any other", () => {
		const p = page({ windowNames: { "7": "Alpha" } });
		write([p], { windowNames: { "7": "Alpha", "8": "Beta" } });
		assert.equal(p.name(8), "Beta");
	});

	test("the worker's refresh message: the names are read again and taken", () => {
		const p = page({ windowNames: { "7": "Alpha" } });
		const mark = p.live.mark();
		p.live.take({ windowNames: { "7": "Alpha", "8": "Beta" }, windowColors: { "8": "color4" } }, mark, ["windowNames", "windowColors"]);
		assert.equal(p.name(8), "Beta");
		assert.equal(p.color(8), "color4");
		assert.deepEqual(p.told, [["windowNames", "windowColors"]]);
	});

	test("that read does not undo a rename heard while it was on its way", () => {
		const p = page({ windowNames: { "7": "Alpha" } });
		const mark = p.live.mark();
		write([p], { windowNames: { "7": "Alpha 2" } });
		p.live.take({ windowNames: { "7": "Alpha" }, windowColors: {} }, mark, ["windowNames", "windowColors"]);
		assert.equal(p.name(7), "Alpha 2");
	});

	test("a read of two keys leaves the others alone", () => {
		const p = page({ windowAge: [1, 2], windowNames: {} });
		p.live.take({ windowNames: { "1": "A" } }, p.live.mark(), ["windowNames", "windowColors"]);
		assert.deepEqual(idList(p.live.get("windowAge")), [1, 2]);
	});
});

describe("more than one Tab Manager Plus page open (popup, own tab, pop-out window)", () => {
	test("a rename made from one shows in all of them", () => {
		const popup = page({ windowNames: { "5": "Work" } });
		const ownTab = page({ windowNames: { "5": "Work" } });
		const popout = page({ windowNames: { "5": "Work" } });
		write([popup, ownTab, popout], { windowNames: { "5": "Play" }, windowColors: { "5": "color9" } });
		for (const p of [popup, ownTab, popout]) {
			assert.equal(p.name(5), "Play");
			assert.equal(p.color(5), "color9");
		}
	});

	test("a page opened later reads what the earlier rename wrote", () => {
		const first = page({ windowNames: { "5": "Work" } });
		write([first], { windowNames: { "5": "Play" } });
		const later = page({ windowNames: { "5": "Play" } });
		assert.equal(later.name(5), first.name(5));
	});
});

describe("other writes", () => {
	test("a settings import (or any other key) tells nobody and changes nothing", () => {
		const p = page({ windowNames: { "5": "Work" } });
		write([p], { theme: "dark", tabWidth: 650, layout: "blocks", version: "7.1.0" });
		assert.deepEqual(p.told, []);
		assert.equal(p.name(5), "Work");
		assert.deepEqual(p.live.changedSince(p.live.mark()), []);
	});

	test("the saved windows changed (an import, another page): told, by key", () => {
		const p = page();
		write([p], { sessions: { s1: { tabs: [] } }, theme: "dark" });
		assert.deepEqual(p.told, [["sessions"]]);
	});

	test("the window order and the last-active times are followed the same way", () => {
		const p = page({ windowAge: [1, 2], windowLastActive: { "1": 1000 } });
		write([p], { windowAge: [2, 1] });
		write([p], { windowLastActive: { "1": 1000, "2": 2000 } });
		assert.deepEqual(idList(p.live.get("windowAge")), [2, 1]);
		assert.equal(idMap<number>(p.live.get("windowLastActive")).get(2), 2000);
		assert.deepEqual(p.told, [["windowAge"], ["windowLastActive"]]);
	});

	test("storage.session and storage.sync are not storage.local", () => {
		const p = page({ windowNames: { "5": "Work" } });
		p.live.onChanged({ windowNames: { newValue: {} } }, "session");
		p.live.onChanged({ windowNames: { newValue: {} } }, "sync");
		assert.equal(p.name(5), "Work");
		assert.deepEqual(p.told, []);
	});

	test("a watcher that left hears nothing more", () => {
		const live = new LiveStorage<Key>(KEYS);
		let calls = 0;
		const stop = live.watch(() => { calls++; });
		live.onChanged({ windowNames: { newValue: {} } }, "local");
		stop();
		live.onChanged({ windowNames: { newValue: { "1": "A" } } }, "local");
		assert.equal(calls, 1);
	});
});

describe("a window card's first render is its final one", () => {
	const tabs = [{ url: "https://github.com/a", title: "a", status: "complete" }, { url: "https://github.com/b", title: "b", status: "complete" }];

	test("the name the user gave it", () => {
		assert.deepEqual(firstName(undefined, "Work", tabs), { name: "Work", auto_name: "", tabsKey: "" });
	});

	// Firefox gives every window a title; the card of a named window read
	// "Work - Inbox" at opening and "Work" after the next name or color
	// change, as the title went first in the first render only
	test("the name the user gave goes before the window's own title (Firefox), in every step alike", () => {
		assert.equal(firstName("Work - Inbox", "Work", tabs).name, "Work");
		assert.equal(givenName("Work - Inbox", "Work"), "Work");
	});

	test("a window without a name shows its title when it has one (Firefox), also after a color change", () => {
		assert.deepEqual(firstName("Inbox", "", tabs), { name: "Inbox", auto_name: "", tabsKey: "" });
		assert.equal(givenName("Inbox", ""), "Inbox");
		assert.equal(givenName("Inbox", undefined), "Inbox");
	});

	test("no name and no title (Chrome): none, the automatic name is used", () => {
		assert.equal(givenName(undefined, ""), "");
		assert.equal(givenName("", undefined), "");
	});

	test("the card applies one rule in its first render, a tab refresh and a name or color change", () => {
		const text = readFileSync(new URL("../src/popup/views/Window.tsx", import.meta.url), "utf8");
		assert.equal((text.match(/givenName\(this\.props\.window\.title, this\.props\.name\)/g) || []).length, 2, "checkSettings and update()");
		assert.ok(/firstName\(props\.window\.title, props\.name, props\.tabs\)/.test(text), "the constructor");
		assert.ok(!/name = this\.props\.window\.title;/.test(text) && !/const name = this\.props\.name \|\| "";/.test(text), "no second rule");
	});

	test("no name: the automatic one, from the tabs", () => {
		const s = firstName(undefined, "", tabs);
		assert.equal(s.name, "");
		assert.equal(s.auto_name, "GitHub");
		assert.equal(s.tabsKey, "https://github.com/a\nhttps://github.com/b");
	});

	test("a tab still loading: named now, and again once it settled", () => {
		const s = firstName(undefined, undefined, [...tabs, { url: "", pendingUrl: "https://example.com/", status: "loading" }]);
		assert.notEqual(s.auto_name, "");
		assert.equal(s.tabsKey, "");
	});

	test("no tabs: nothing", () => {
		assert.deepEqual(firstName(undefined, undefined, []), { name: "", auto_name: "", tabsKey: "" });
	});
});

describe("opening the popup does not read per window", () => {
	const src = (p : string) => readFileSync(new URL("../src/popup/" + p, import.meta.url), "utf8");

	test("a window card, a tab tile and a saved window read nothing from storage", () => {
		for (const file of ["views/Window.tsx", "views/Tab.tsx", "views/Session.tsx"]) {
			const text = src(file);
			assert.ok(!/storage\.(local|session|sync)\b/.test(text), file + ": storage");
			assert.ok(!/getLocalStorage|getSetting\(/.test(text), file + ": storage helpers");
		}
	});

	// An open hover card asks the window card for its name (shownName) in
	// the manager's render that brings the new prop, one step before the card
	// copies it into its state: without a second render the hover card kept
	// the old name after a write that no refresh message followed.
	test("a card that took a new name has the manager render once more, for an open hover card", () => {
		const text = src("views/Window.tsx");
		const from = text.indexOf("\tcheckSettings = () => {");
		const body = text.slice(from, text.indexOf("\n\t}\n", from));
		assert.ok(from > 0 && /setState\(\{ name: name \}, \(\) => \{[^}]*this\.context\.rerender\(\);/s.test(body), "rerender after the name is in the state");
	});

	// A search typed while the popup boots is handed over at the end of
	// mounting and looks through the saved windows in the state. They came
	// with the boot read and are put in the state right before: that
	// setState has to be in (awaited) first, or the search finds none of them.
	test("the saved windows are in the state before the search typed while booting runs", () => {
		const text = src("views/TabManager.tsx");
		const shown = text.indexOf("this.showSessions(copy);");
		const keys = text.indexOf("window.takeEarlyKeys ?");
		assert.ok(shown > 0 && keys > shown, "order");
		assert.ok(/await new Promise<void>\(\(resolve\) => this\.setState\(\{\}, resolve\)\);/.test(text.slice(shown, keys)), "the commit is awaited");
	});

	test("a refresh of the list asks for the windows and reads no storage", () => {
		const text = src("views/TabManager.tsx");
		const from = text.indexOf("\tupdate = async () => {");
		const to = text.indexOf("\n\t}\n", from);
		assert.ok(from > 0 && to > from, "update() found");
		const body = text.slice(from, to);
		assert.equal((body.match(/windows\.getAll\(/g) || []).length, 1);
		assert.ok(!/getLocalStorage|storage\.local/.test(body), "no storage read");
	});

	test("the boot makes two storage reads (everything for the first frame; the saved windows) and one windows query", () => {
		const text = src("boot.ts");
		assert.equal((text.match(/storage\.local\.get\(/g) || []).length, 2);
		assert.equal((text.match(/windows\.getAll\(/g) || []).length, 1);
	});

	test("every key the list is drawn from is read at boot and followed", () => {
		const text = src("boot.ts");
		const first = /const FIRST_KEYS = \[([^\]]+)\]/.exec(text)![1];
		const followed = /export const LIVE_KEYS = \[([^\]]+)\]/.exec(text)![1];
		for (const key of ["S.windowAge", "S.windowLastActive", "S.windowNames", "S.windowColors"]) {
			assert.ok(first.includes(key), key + " is read for the first frame");
			assert.ok(followed.includes(key), key + " is followed");
		}
		assert.ok(followed.includes("S.sessions"));
		// the listener is on before the read starts (popup.tsx)
		const popup = src("popup.tsx");
		assert.ok(popup.indexOf("startLive()") > 0 && popup.indexOf("startLive()") < popup.indexOf("fetchBootData(window.extensionVersion"));
	});
});
