import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The icon's menu is drawn by the system with its own emoji font. Windows 10's
// font stops at the emoji of 2019: the window emoji (U+1FA9F, 2020) shows as
// an empty box there, and nobody tests on Windows 10. So the titles keep away
// from the block the newer emoji live in (Symbols and Pictographs Extended-A,
// U+1FA00 on; its few 2019 entries are given up with it).
const source = readFileSync(new URL("../src/service_worker/ui/context_menus.ts", import.meta.url), "utf8");
const titles = [...source.matchAll(/title: "([^"]+)"/g)].map((m) => m[1]);

test("the menu has its entries", () => {
	assert.ok(titles.length >= 12, titles.length + " titles found");
	assert.ok(titles.some((t) => t.includes("Open in own window")));
});

test("no menu title uses an emoji newer than Windows 10 can draw", () => {
	for (const title of titles) {
		for (const ch of title) {
			const cp = ch.codePointAt(0)!;
			assert.ok(cp < 0x1FA00, JSON.stringify(title) + " has U+" + cp.toString(16).toUpperCase());
		}
	}
});

test("every menu title starts with its own emoji and a space", () => {
	const marks = titles.map((t) => [...t][0]);
	for (const title of titles) assert.match(title, /^\P{L}+ \p{L}/u, title);
	assert.equal(new Set(marks.slice(0, 4)).size, Math.min(4, marks.length), "the open entries share an emoji: " + marks.slice(0, 4).join(" "));
});
