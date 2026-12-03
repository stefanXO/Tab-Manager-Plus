"use strict";

// A focused <input type="number"> steps its value when the mouse wheel (or a
// trackpad swipe) passes over it, and the options store a number the moment
// it changes. A user who had clicked into "Limit Tabs Per Window" found it at
// 0 and later at 25 without typing anything: he had scrolled the options
// page with the pointer over the field. Every number field must give up the
// focus on a wheel event (the page then scrolls instead).
// The effect itself is checked in a real browser (it is the browser's own
// default action): this test keeps a new number field from being added
// without the guard.
// Run with: npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../src/popup", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

function sourceFiles(dir : string) : string[] {
	const out : string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) out.push(...sourceFiles(path));
		else if (/\.(tsx|jsx)$/.test(entry.name)) out.push(path);
	}
	return out;
}

test("every number field under src/popup gives up the focus on a wheel event", () => {
	const fields : string[] = [];
	const unguarded : string[] = [];
	for (const file of sourceFiles(root)) {
		const source = readFileSync(file, "utf8");
		for (const match of source.matchAll(/<input\b[^>]*\btype="number"[^>]*>/g)) {
			const where = `${file.slice(root.length + 1)}: ${match[0]}`;
			fields.push(where);
			if (!/\bonWheel=\{blurOnWheel\}/.test(match[0])) unguarded.push(where);
		}
	}
	assert.ok(fields.length > 0, "no number field found: the pattern of this test is out of date");
	assert.deepEqual(unguarded, [], "add onWheel={blurOnWheel} (views/options/NumberOption.tsx):\n" + unguarded.join("\n"));
});
