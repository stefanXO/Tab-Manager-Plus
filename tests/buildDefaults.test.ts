"use strict";

// The optional defaults.local.json of a self-built extension: its checks
// (scripts/buildDefaults.mjs) against the real SETTING_DEFAULTS, and the file
// loader. Run with: npm test  (== node --test tests/)

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as esbuild from "esbuild";
import { workerOptions } from "../scripts/bundle.mjs";
import { buildDefaultsProblems, builtInDefaults, loadBuildDefaults } from "../scripts/buildDefaults.mjs";

const defaults = await builtInDefaults();

describe("builtInDefaults", () => {
	test("is the table of src/helpers/settings.ts", () => {
		assert.equal(defaults.tabWidth, 800);
		assert.equal(defaults.animations, true);
		assert.equal(defaults.layout, "vertical");
	});
});

describe("buildDefaultsProblems", () => {
	test("an empty object and valid values are fine", () => {
		assert.deepEqual(buildDefaultsProblems({}, defaults), []);
		assert.deepEqual(buildDefaultsProblems({ layout: "blocks", tabLimit: 20, animations: false, theme: "dark" }, defaults), []);
	});
	test("an unknown key is named", () => {
		assert.deepEqual(buildDefaultsProblems({ nope: 1 }, defaults), ["nope: unknown setting"]);
	});
	test("a value of another type than the default is refused", () => {
		assert.match(buildDefaultsProblems({ animations: "yes" }, defaults)[0], /^animations: wrong type/);
		assert.match(buildDefaultsProblems({ tabLimit: "20" }, defaults)[0], /^tabLimit: wrong type/);
		assert.match(buildDefaultsProblems({ theme: 1 }, defaults)[0], /^theme: wrong type/);
	});
	test("the limits of the settings file apply", () => {
		assert.match(buildDefaultsProblems({ tabWidth: 100 }, defaults)[0], /^tabWidth: out of range/);
		assert.match(buildDefaultsProblems({ layout: "grid" }, defaults)[0], /^layout: not one of/);
	});
	test("every problem is listed", () => {
		assert.equal(buildDefaultsProblems({ a: 1, animations: 2 }, defaults).length, 2);
	});
	test("anything but an object is refused", () => {
		for (const value of [null, [], "x", 3, true]) assert.equal(buildDefaultsProblems(value, defaults).length, 1);
	});
});

describe("loadBuildDefaults", () => {
	const dir = mkdtempSync(join(tmpdir(), "tmp-defaults-"));
	const write = (text : string) => { const file = join(dir, "d.json"); writeFileSync(file, text); return file; };

	test("returns the checked object", async () => {
		assert.deepEqual(await loadBuildDefaults(write('{"tabLimit": 5}')), { tabLimit: 5 });
	});
	test("a file that is not JSON fails with its name", async () => {
		await assert.rejects(loadBuildDefaults(write("{")), /d\.json is not valid JSON/);
	});
	test("a bad key fails with the problem", async () => {
		await assert.rejects(loadBuildDefaults(write('{"nope": 1}')), /cannot be used:\n {2}nope: unknown setting/);
	});
	test("cleanup", () => rmSync(dir, { recursive: true, force: true }));
});

describe("the bundles", () => {
	const base = { browser: "chrome" as const, dev: true, outDir: "build/test", version: "7.0.0" };
	const built = async (buildDefaults? : object) => (await esbuild.build({ ...workerOptions({ ...base, buildDefaults }), logLevel: "silent" })).outputFiles.find((f) => f.path.endsWith(".js")).text;

	test("carry the defaults of the file", async () => {
		assert.match(await built({ tabLimit: 37 }), /Object\.assign\(SETTING_DEFAULTS, \{ "tabLimit": 37 \}\)/);
	});
	test("carry nothing without the file", async () => {
		assert.ok(!(await built()).includes("Object.assign(SETTING_DEFAULTS"));
	});
});
