import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countedTabs, isOwnPage, isOwnWindow, shownWindows } from "../src/helpers/ownWindow.ts";

const PAGE = "chrome-extension://abcdefghijklmnop/popup.html";
const win = (...urls : (string | undefined)[]) => ({ tabs: urls.map((url) => ({ url })) });

test("Tab Manager Plus's page in a tab: the own tab and the pop-out window", () => {
	assert.equal(isOwnPage(PAGE, PAGE), true);
	assert.equal(isOwnPage(PAGE + "?popout=true", PAGE), true);
	assert.equal(isOwnPage(PAGE + "#x", PAGE), true);
	// another page of the extension, another extension, a web page, no url
	assert.equal(isOwnPage(PAGE + "x", PAGE), false);
	assert.equal(isOwnPage("chrome-extension://abcdefghijklmnop/options.html", PAGE), false);
	assert.equal(isOwnPage("chrome-extension://zzzz/popup.html", PAGE), false);
	assert.equal(isOwnPage("https://example.com/popup.html", PAGE), false);
	assert.equal(isOwnPage(undefined, PAGE), false);
	assert.equal(isOwnPage("", PAGE), false);
});

test("its own window is a window with Tab Manager Plus as the only tab", () => {
	assert.equal(isOwnWindow(win(PAGE + "?popout=true"), PAGE), true);
	assert.equal(isOwnWindow(win(PAGE), PAGE), true);
	// the own tab next to other tabs: that window has tabs to manage
	assert.equal(isOwnWindow(win(PAGE, "https://example.com/"), PAGE), false);
	assert.equal(isOwnWindow(win(PAGE, PAGE), PAGE), false);
	assert.equal(isOwnWindow(win("https://example.com/"), PAGE), false);
	assert.equal(isOwnWindow(win(undefined), PAGE), false);
	assert.equal(isOwnWindow({ tabs: [] }, PAGE), false);
	assert.equal(isOwnWindow({}, PAGE), false);
});

test("a page that is still loading counts by its pending url", () => {
	assert.equal(isOwnWindow({ tabs: [{ pendingUrl: PAGE + "?popout=true" }] }, PAGE), true);
});

test("the list leaves the own window out only while the setting is on", () => {
	const a = win("https://a.example/"), own = win(PAGE + "?popout=true"), mixed = win(PAGE, "https://b.example/");
	assert.deepEqual(shownWindows([a, own, mixed], PAGE, true), [a, mixed]);
	assert.deepEqual(shownWindows([a, own, mixed], PAGE, false), [a, own, mixed]);
	assert.deepEqual(shownWindows([own], PAGE, true), []);
});

test("the setting is on by default and the list is built through it", () => {
	const settings = readFileSync(new URL("../src/helpers/settings.ts", import.meta.url), "utf8");
	assert.match(settings, /hideOwnWindow: true/);
	const view = readFileSync(new URL("../src/popup/views/TabManager.tsx", import.meta.url), "utf8");
	assert.match(view, /shownWindows\(all, browser\.runtime\.getURL\("popup\.html"\), this\.state\.hideOwnWindow\)/);
});

test("the badge counts with the list", () => {
	const tabs = [
		{ windowId: 1, url: "https://a.example/" }, { windowId: 1, url: "https://b.example/" },
		{ windowId: 2, url: PAGE + "?popout=true" },
		{ windowId: 3, url: PAGE }, { windowId: 3, url: "https://c.example/" },
	];
	assert.equal(countedTabs(tabs, PAGE, true), 4);
	assert.equal(countedTabs(tabs, PAGE, false), 5);
	assert.equal(countedTabs([], PAGE, true), 0);
});
