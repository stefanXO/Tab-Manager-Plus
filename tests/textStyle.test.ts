import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { applyTextStyle, readTextSize, readTextWeight, TEXT_SIZES, TEXT_WEIGHTS } from "../src/helpers/textStyle.ts";
import { settingProblem } from "../src/popup/settingsFile.ts";

const css = (path : string) : string => readFileSync(new URL("../css/" + path, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// readTextSize / readTextWeight: the stored value, "normal" for anything else
// ---------------------------------------------------------------------------
describe("readTextSize, readTextWeight", () => {
	test("keep the known values", () => {
		for (const size of TEXT_SIZES) assert.equal(readTextSize(size), size);
		for (const weight of TEXT_WEIGHTS) assert.equal(readTextWeight(weight), weight);
	});
	test("missing or unknown -> normal", () => {
		for (const bad of [undefined, null, "", "huge", "Large", 1.15, true, {}]) {
			assert.equal(readTextSize(bad), "normal");
			assert.equal(readTextWeight(bad), "normal");
		}
		// each setting only knows its own words
		assert.equal(readTextSize("bold"), "normal");
		assert.equal(readTextWeight("large"), "normal");
	});
});

// ---------------------------------------------------------------------------
// applyTextStyle: attributes on <html>, none for normal
// ---------------------------------------------------------------------------
describe("applyTextStyle", () => {
	const g = globalThis as { document? : unknown };
	const had = g.document;
	afterEach(() => { g.document = had; });
	const page = () => {
		const dataset : Record<string, string> = {};
		g.document = { documentElement: { dataset } };
		return dataset;
	};
	test("sets both attributes", () => {
		const dataset = page();
		applyTextStyle("large", "bold");
		assert.deepEqual(dataset, { textSize: "large", textWeight: "bold" });
		applyTextStyle("small", "bold");
		assert.deepEqual(dataset, { textSize: "small", textWeight: "bold" });
	});
	test("normal takes the attribute away again", () => {
		const dataset = page();
		applyTextStyle("large", "bold");
		applyTextStyle("normal", "normal");
		assert.deepEqual(dataset, {});
	});
	test("a boot cache from before the setting, or garbage: nothing set", () => {
		const dataset = page();
		applyTextStyle(undefined, undefined);
		applyTextStyle("huge", 700);
		assert.deepEqual(dataset, {});
	});
});

// ---------------------------------------------------------------------------
// the settings file takes the same words
// ---------------------------------------------------------------------------
describe("settings file", () => {
	const defaults = { textSize: "normal", textWeight: "normal" };
	test("every choice passes, anything else is refused", () => {
		for (const size of TEXT_SIZES) assert.equal(settingProblem("textSize", size, defaults), undefined);
		for (const weight of TEXT_WEIGHTS) assert.equal(settingProblem("textWeight", weight, defaults), undefined);
		assert.match(settingProblem("textSize", "huge", defaults)!, /^not one of x-small, small, normal, large, x-large/);
		assert.match(settingProblem("textWeight", 700, defaults)!, /text/);
	});
});

// ---------------------------------------------------------------------------
// the stylesheet: the tokens, and every text size multiplied by the factor
// ---------------------------------------------------------------------------
describe("css tokens", () => {
	const tokens = css("base/tokens.css");
	test("normal is a factor of 1 and weight 400, so nothing moves by default", () => {
		assert.match(tokens, /^\t--tmp-font-size: 1;$/m);
		assert.match(tokens, /^\t--tmp-font-weight: 400;$/m);
	});
	test("each other choice has its rule on <html>", () => {
		for (const size of TEXT_SIZES) {
			if (size !== "normal") assert.ok(tokens.includes('html[data-text-size="' + size + '"] { --tmp-font-size: '), size);
		}
		assert.ok(tokens.includes('html[data-text-weight="bold"] { --tmp-font-weight: '));
	});
	test("plain text takes the weight, the popup's own text the size", () => {
		const type = css("base/typography.css");
		assert.match(type, /body \{[^}]*font-weight: var\(--tmp-font-weight\);/);
		// fields and buttons do not inherit a weight from the body on their own
		assert.match(type, /button, input, select, textarea \{\s*font-weight: var\(--tmp-font-weight\);/);
		assert.match(type, /#root \{\s*font-size: calc\(1em \* var\(--tmp-font-size\)\);/);
	});

	// A text size written as a length (rem, px, pt) does not follow the
	// setting unless it is multiplied by the factor. These keep their size on
	// purpose: they sit in boxes of a fixed size.
	const FIXED = new Set([
		"components/controls.css: 2rem",   // the number fields (tab limit, popup size): 6rem wide
		"layout/view-blocks.css: 11px",    // a card's "25 minutes ago", next to its action buttons
		"components/tab.css: 0.5rem",      // the state chips on a tile: 0.5rem tall
		"components/tab.css: 0.4375rem",   // a collapsed tab group's count badge on its label: 9px tall
		"components/tab.css: 0.5625rem",   // the same badge in Big Blocks: 13px tall
	]);
	// pages of their own (the changelog, the guide), and the reset
	const SKIPPED = new Set(["components/changelog.css", "components/documentation.css", "components/icons.css", "base/normalize.css", "base/typography.css", "base/body-font.css", "base/tokens.css"]);
	test("every text size in the popup follows --tmp-font-size", () => {
		const loose : string[] = [];
		for (const dir of ["base", "components", "layout"]) {
			for (const file of readdirSync(new URL("../css/" + dir + "/", import.meta.url))) {
				const name = dir + "/" + file;
				if (!file.endsWith(".css") || SKIPPED.has(name)) continue;
				for (const m of css(name).matchAll(/font(?:-size)?:\s*([^;]*);/g)) {
					const value = m[1];
					// inherit, em and % follow their parent; a font-weight is not matched
					if (!/\d(?:rem|px|pt)\b/.test(value) || value.includes("var(--tmp-font-size)")) continue;
					if (!FIXED.has(name + ": " + value.trim())) loose.push(name + ": " + value.trim());
				}
			}
		}
		assert.deepEqual(loose, []);
	});
});
