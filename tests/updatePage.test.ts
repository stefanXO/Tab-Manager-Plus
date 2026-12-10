"use strict";

// When the "what's new" page opens by itself after an update
// (src/helpers/updatePage.ts, called from runtime.onInstalled in the worker).
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import * as esbuild from "esbuild";
import { workerOptions } from "../scripts/bundle.mjs";
import { opensUpdatePage } from "../src/helpers/updatePage.ts";

describe("opensUpdatePage: an update across a major or minor version", () => {
	for (const [from, to] of [
		["5.2.4", "7.1.0"],
		["6.0.0", "7.1.0"],
		["7.0.0", "7.1.0"],
		["7.0.1", "7.1.0"],
		["7.1.3", "7.2.0"],
		["7.9.0", "7.10.0"],
		["7.9.9", "8.0.0"],
		["7.0", "7.1.0"],
		["7", "7.1.0"],
		["7.0.0.4", "7.1.0"],
	]) {
		test(`${from} to ${to} opens it`, () => {
			assert.equal(opensUpdatePage("update", from, to), true);
		});
	}
});

describe("opensUpdatePage: nothing new to show", () => {
	for (const [from, to, why] of [
		["7.1.0", "7.1.1", "a patch release"],
		["7.1.1", "7.1.12", "a patch release"],
		["7.1.0", "7.1.0", "a reload"],
		["7.1.0", "7.0.0", "a downgrade"],
		["8.0.0", "7.1.0", "a downgrade"],
		["7.10.0", "7.9.0", "a downgrade, compared as numbers"],
		["7.1.0.1", "7.1.0.2", "a fourth number"],
	]) {
		test(`${from} to ${to} does not (${why})`, () => {
			assert.equal(opensUpdatePage("update", from, to), false);
		});
	}

	for (const previous of [undefined, null, "", "abc", "7.x.0", "v7.0.0", "7.0.0-beta", " 7.0.0", "7..0", 7, {}]) {
		test(`previous version ${JSON.stringify(previous)} does not`, () => {
			assert.equal(opensUpdatePage("update", previous, "7.1.0"), false);
		});
	}

	test("a manifest version that cannot be read does not", () => {
		assert.equal(opensUpdatePage("update", "7.0.0", undefined), false);
		assert.equal(opensUpdatePage("update", "7.0.0", "next"), false);
	});
});

describe("opensUpdatePage: only for the reason \"update\"", () => {
	for (const reason of ["install", "chrome_update", "browser_update", "shared_module_update", undefined, ""]) {
		test(`reason ${JSON.stringify(reason)} does not, whatever the versions`, () => {
			assert.equal(opensUpdatePage(reason, "7.0.0", "7.1.0"), false);
			assert.equal(opensUpdatePage(reason, undefined, "7.1.0"), false);
		});
	}
});

// The real worker, bundled as build.mjs bundles it and run against a browser
// that only records: every browser.* call answers with an empty result, the
// listeners are kept, and tabs.create is written down. The bundle takes
// `browser` from the global when there is one (webextension-polyfill).
async function loadWorker(manifestVersion : string) {
	const built = await esbuild.build({ ...workerOptions({ browser: "chrome", dev: false, outDir: "build/test", version: manifestVersion }), logLevel: "silent" });
	const created : any[] = [];
	const listeners : Record<string, Function[]> = {};
	const node = (path : string) : any => new Proxy(function () {}, {
		get(_t, prop) {
			if (typeof prop !== "string" || prop === "then") return undefined;
			return node(path + "." + prop);
		},
		apply(_t, _this, args) {
			if (path.endsWith(".addListener")) {
				(listeners[path.slice(0, -".addListener".length)] ||= []).push(args[0]);
				return undefined;
			}
			if (path === "runtime.getManifest") return { version: manifestVersion, manifest_version: 3 };
			if (path === "runtime.getURL") return "chrome-extension://test/" + args[0];
			if (path === "tabs.create") created.push(args[0]);
			if (/\.(getAll|query|getContexts|getViews)$/.test(path)) return Promise.resolve([]);
			return Promise.resolve({});
		}
	});
	// a plain object at the top: the bundle copies the namespaces of `browser` by name
	const browser : Record<string, unknown> = {};
	for (const name of ["action", "alarms", "commands", "contextMenus", "permissions", "runtime", "sessions", "storage", "tabs", "windows"]) browser[name] = node(name);
	const sandbox : Record<string, unknown> = {
		browser, chrome: { runtime: { id: "test" } }, // only looked at by the polyfill
		console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
		setTimeout, clearTimeout, setInterval, clearInterval, URL, TextEncoder, TextDecoder, crypto: globalThis.crypto, navigator: { userAgent: "test" }
	};
	sandbox.globalThis = sandbox;
	sandbox.self = sandbox;
	vm.runInNewContext(built.outputFiles[0].text, sandbox);
	const onInstalled = listeners["runtime.onInstalled"] || [];
	return { created, onInstalled };
}

describe("the worker's onInstalled, as bundled", () => {
	const urls = async (manifestVersion : string, details : object) => {
		const { created, onInstalled } = await loadWorker(manifestVersion);
		assert.equal(onInstalled.length, 1, "one onInstalled listener");
		const before = created.length;
		await Promise.resolve(onInstalled[0](details)).catch(() => {});
		return created.slice(before).map((c) => c && c.url).filter((u) => typeof u === "string" && u.includes("changelog"));
	};

	test("an update from 7.0.0 to 7.1.0 opens changelog.html?update, once", async () => {
		assert.deepEqual(await urls("7.1.0", { reason: "update", previousVersion: "7.0.0" }), ["changelog.html?update"]);
	});

	test("an update from 5.2.4 or 6.0.0 still does", async () => {
		assert.deepEqual(await urls("7.1.0", { reason: "update", previousVersion: "5.2.4" }), ["changelog.html?update"]);
		assert.deepEqual(await urls("7.1.0", { reason: "update", previousVersion: "6.0.0" }), ["changelog.html?update"]);
	});

	test("a patch release, a reload, a browser update and an install open nothing", async () => {
		assert.deepEqual(await urls("7.1.1", { reason: "update", previousVersion: "7.1.0" }), []);
		assert.deepEqual(await urls("7.1.0", { reason: "update", previousVersion: "7.1.0" }), []);
		assert.deepEqual(await urls("7.1.0", { reason: "chrome_update" }), []);
		assert.deepEqual(await urls("7.1.0", { reason: "browser_update" }), []);
		assert.deepEqual(await urls("7.1.0", { reason: "install" }), []);
	});
});
