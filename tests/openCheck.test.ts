"use strict";

// tools/open-check/check.mjs gates what opening the real action popup costs
// (see its README). Cheap guard here, no Chrome: the budget's caps are counts
// in sane bounds, every capped metric is one the harness reports, the gate
// covers a narrow and the widest popup, and CI runs it.
// Run with: npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p : string) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const check = read("tools/open-check/check.mjs");
const budget = JSON.parse(read("tools/open-check/budget.json"));
const pkg = JSON.parse(read("package.json"));

test("the budget caps are whole counts in sane bounds, each a metric the harness reports", () => {
	const caps = Object.entries(budget.max as Record<string, number>);
	assert.ok(caps.length >= 5, "caps");
	for (const [name, cap] of caps) {
		assert.ok(Number.isInteger(cap) && cap >= 1 && cap <= 100, name + " = " + cap);
		assert.ok(check.includes("['" + name + "', "), name + " is a column of check.mjs");
	}
	// one full layout per open is the first frame; the width queries made 15+
	assert.ok(budget.max.fullLayouts <= 5, "fullLayouts stays tight");
});

test("npm run open:check measures a narrow and the widest popup against the budget", () => {
	const script = pkg.scripts["open:check"] as string;
	assert.match(script, /^node tools\/open-check\/check\.mjs /);
	assert.match(script, /--budget tools\/open-check\/budget\.json/);
	const widths = /--width ([\d,]+)/.exec(script);
	assert.ok(widths, "--width");
	const list = widths[1].split(",").map(Number);
	assert.ok(list.some((w) => w <= 540), "a width inside the narrow layouts' range");
	assert.ok(list.includes(800), "the widest popup");
});

test("CI runs it", () => {
	assert.match(read(".github/workflows/open-speed.yml"), /npm run open:check/);
});
