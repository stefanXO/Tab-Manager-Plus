"use strict";

// tools/refresh-check/check.mjs measures what the open popup does when one
// thing happens in the browser (see its README; firefox.mjs runs the same
// scenarios in Firefox). Cheap guard here, no Chrome:
// every scenario has caps, every cap is a count the harness reports, a popup
// that nothing happens to does nothing, and CI runs it.
// Run with: npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p : string) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const scenarioFile = read("tools/refresh-check/scenarios.mjs");
const budget = JSON.parse(read("tools/refresh-check/budget.json")) as { max : Record<string, Record<string, number>> };
const pkg = JSON.parse(read("package.json"));

const scenarios = [...scenarioFile.matchAll(/^\t\{name: '(\w+)', what: '/gm)].map((m) => m[1]);

test("the harness has its scenarios, each with caps in the budget and the other way round", () => {
	assert.ok(scenarios.length >= 12, "scenarios: " + scenarios.join(", "));
	for (const name of ["idle", "title", "titleTicks", "soundStart", "load", "open", "close", "wakeMany", "busy", "dragOver"]) assert.ok(scenarios.includes(name), name);
	assert.deepEqual(Object.keys(budget.max).sort(), [...scenarios].sort());
});

test("the caps are counts the harness reports, in sane bounds", () => {
	for (const [name, caps] of Object.entries(budget.max)) {
		// a tab that keeps changing also has a cap on how long the list may stay behind
		assert.deepEqual(Object.keys(caps).sort(), name === "titleTicks" ? ["commits", "firstRefreshMs", "refreshes", "tilePasses"] : ["commits", "refreshes", "tilePasses"], name);
		for (const [k, cap] of Object.entries(caps)) {
			assert.ok(scenarioFile.includes("['" + k + "', "), k + " is a column of the table");
			assert.ok(typeof cap === "number" && cap >= 0 && cap <= (k === "firstRefreshMs" ? 2000 : 100), name + "." + k + " = " + cap);
		}
		assert.ok(Number.isInteger(caps.refreshes) && Number.isInteger(caps.commits), name + ": whole counts");
	}
});

test("a popup that nothing happens to does nothing, nor one next to a tab that plays on", () => {
	assert.deepEqual(budget.max.idle, { refreshes: 0, commits: 0, tilePasses: 0 });
	assert.equal(budget.max.soundPlays.refreshes, 0);
	assert.equal(budget.max.soundPlays.tilePasses, 0);
});

test("a drag over the list asks the browser for nothing", () => {
	assert.equal(budget.max.dragOver.refreshes, 0);
});

test("one event costs no more than one refresh", () => {
	for (const name of ["title", "favicon", "soundStart", "soundStop", "mute", "activate"]) assert.equal(budget.max[name].refreshes, 1, name);
});

test("npm run refresh:check runs it against the budget, and CI runs that", () => {
	const script = pkg.scripts["refresh:check"] as string;
	assert.match(script, /^node tools\/refresh-check\/check\.mjs /);
	assert.match(script, /--budget tools\/refresh-check\/budget\.json/);
	assert.match(read(".github/workflows/open-speed.yml"), /npm run refresh:check/);
});

test("the probe is never part of a build", () => {
	assert.ok(!read("build.mjs").includes("refresh-check"));
	assert.ok(!read("popup.html").includes("refresh-probe"));
});
