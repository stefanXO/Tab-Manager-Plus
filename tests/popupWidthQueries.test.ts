"use strict";

// Chrome lays an extension's action popup out at 25px wide first, on every
// frame that changes anything (opening, a hover). A width query in the
// popup's stylesheet that does not give the same answer at 25px as at the
// popup's own width switches on and off twice per frame, and each switch
// restyles the whole popup: with ~150 tabs and 17 saved windows a hover took
// 0.5-3 s per frame (an unguarded `max-width: 540px` in documentation.css,
// which css/popup.css bundles too). Starting the queries at 100px kept a
// wider popup quiet, but a popup inside their range (the width setting at
// 540px or less, or a wider one shown smaller at browser zoom) still switched
// them on every frame and opened twice as slowly. So the popup's stylesheet
// has no max-width query at all: the narrow rules hang off classes on <html>
// (src/helpers/widthClasses.ts, which ignores the 25px pass), and a min-width
// query is only allowed above the widest popup (800px), where it is false at
// 25px and at every popup width alike. And the frame's fixed parts take the popup's width
// (--popup-width, src/helpers/popup_size.ts), not the viewport's, so that
// pass does not lay every tile out again. Run with: npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p : string) => readFileSync(new URL("../css/" + p, import.meta.url), "utf8");

// css/popup.css and every file it imports
function popupCss() : { file : string, text : string }[] {
	const entry = read("popup.css");
	const files = [...entry.matchAll(/@import\s+"([^"]+)"/g)].map((m) => m[1]);
	assert.ok(files.length > 10, "popup.css imports");
	return files.map((file) => ({ file, text: read(file) }));
}

test("no width query of the popup's stylesheet switches between the 25px pass and a popup's width", () => {
	let seen = 0;
	for (const { file, text } of popupCss()) {
		for (const m of text.matchAll(/@media\s+([^{]+)\{/g)) {
			const query = m[1].trim();
			if (!/width/.test(query)) continue;
			seen++;
			assert.doesNotMatch(query, /max-width/, file + ": " + query + ": use a width class (src/helpers/widthClasses.ts)");
			for (const w of query.matchAll(/min-width:\s*(\d+)px/g)) {
				assert.ok(Number(w[1]) > 800, file + ": " + query + " matches at some popup widths and not at 25px");
			}
		}
	}
	assert.ok(seen > 0, "the wide layouts' queries are still found");
});

// A container query answers its container's width, not the viewport's. It
// stays put through the 25px pass only while the container's width does not
// follow the viewport: the one container, .options-row (two options side by
// side), lives in the options screen, inside .options-container, a fixed part
// of the frame at --popup-width px (the next test). A new container elsewhere
// has to be checked the same way before it joins this list.
test("the popup's container queries answer containers inside the frame's fixed width", () => {
	const containers : string[] = [];
	let queries = 0;
	for (const { file, text } of popupCss()) {
		for (const m of text.matchAll(/([^{}]+)\{[^}]*container-type:\s*(?!normal)[\w-]+/g)) containers.push(file + " " + m[1].replace(/\/\*[\s\S]*?\*\//g, "").trim());
		queries += [...text.matchAll(/@container\s+[^{]*width[^{]*\{/g)].length;
	}
	// .window.vertical: the list view's cards, inside .window-container (the
	// frame's fixed width), as wide as their column (src/popup/columnDrag.ts);
	// .window.block: the block cards, the same way (their age line)
	assert.deepEqual(containers, ["components/options.css .options-row", "layout/view-blocks.css .window-container.blocks .window.block, .window-container.blocks-big .window.block", "layout/view-list.css .window-container.vertical .window.vertical"], "the containers of the popup's stylesheet");
	assert.ok(queries > 0, "the options rows' query is still found");
	const tsx = readFileSync(new URL("../src/popup/views/TabManager.tsx", import.meta.url), "utf8");
	assert.match(tsx, /optionsActive && <div className=\{"options-container"\}>/, "the options screen renders inside .options-container");
});

test("the narrow rules hang off the width classes, at the steps widthClasses.ts sets", () => {
	const steps = /WIDTH_STEPS = \[([^\]]+)\]/.exec(readFileSync(new URL("../src/helpers/widthClasses.ts", import.meta.url), "utf8"));
	assert.ok(steps, "WIDTH_STEPS");
	const known = new Set(steps[1].split(",").map((s) => s.trim()));
	for (const { file, text } of popupCss()) {
		for (const m of text.matchAll(/\.upto-(\d+)/g)) assert.ok(known.has(m[1]), file + ": upto-" + m[1] + " is not one of WIDTH_STEPS");
	}
	assert.match(read("layout/narrow.css"), /:root:where\(\.upto-450\) \{/);
});

test("the frame's fixed parts take the popup's width, not the viewport's", () => {
	const frame = read("layout/frame.css");
	for (const sel of [".window-container, .options-container {", ".window.top {", ".window.searchbox {"]) {
		const at = frame.indexOf(sel);
		assert.ok(at > -1, sel);
		const rule = frame.slice(at, frame.indexOf("}", at));
		assert.match(rule, /width: var\(--popup-width, 100%\)/, sel);
	}
	assert.match(readFileSync(new URL("../src/helpers/popup_size.ts", import.meta.url), "utf8"), /setProperty\("--popup-width"/);
});

// Above 100% browser zoom, or on a screen without the room, Chrome shows the
// popup smaller than the page (at most 800x600 px of the screen) and puts the
// page's scrollbars around the frame. The page has nothing to scroll: they
// take no room, and the frame follows the viewport (frameWidth) (#297).
test("the action popup's page shows no scrollbars of its own", () => {
	const frame = read("layout/frame.css");
	const at = frame.indexOf("html.action-popup {");
	assert.ok(at > -1, "html.action-popup rule");
	const rule = frame.slice(at, frame.indexOf("}", at));
	assert.match(rule, /overflow: hidden;/);
	assert.match(rule, /scrollbar-width: none;/);
	assert.match(frame, /html\.action-popup::-webkit-scrollbar \{\s*display: none;/);
	const size = readFileSync(new URL("../src/helpers/popup_size.ts", import.meta.url), "utf8");
	assert.match(size, /classList\.add\("action-popup"\)/);
	assert.match(size, /setProperty\("--popup-width", frameWidth\(/);
});

// The narrow bar's actions are a row of nine 2rem buttons that do not shrink:
// 314px with gaps and edges. At 300% zoom Chrome shows the popup 266px wide,
// and the row ran 44px out of the left edge (review of PR #321).
test("the narrow action row wraps where it no longer fits", () => {
	const narrow = read("layout/narrow.css");
	const at = narrow.indexOf(":root:where(.upto-313) {");
	assert.ok(at > -1, "the rules under 314px");
	const block = narrow.slice(at, narrow.indexOf("/*", at + 1));
	assert.match(block, /:where\(\.upto-313\) \.window\.searchbox td\.two \{[^}]*flex-wrap: wrap;/);
	assert.ok(block.includes("--searchbox-height: calc(2 * var(--bar-edge) + 3 * var(--bar-button) + 2 * var(--narrow-row-gap));"), "the bar is three rows tall");
});
