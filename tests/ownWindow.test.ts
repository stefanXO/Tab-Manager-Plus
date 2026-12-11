import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countedTabList, countedTabs, countedWindows, focusedBrowserWindow, isOwnPage, isOwnWindow, lastActiveBrowserWindow, shownWindows } from "../src/helpers/ownWindow.ts";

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

test("the setting is on by default", () => {
	// SETTING_DEFAULTS needs the browser to load, so its source is read
	const settings = readFileSync(new URL("../src/helpers/settings.ts", import.meta.url), "utf8");
	assert.match(settings, /^	hideOwnWindow: true,?$/m);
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

test("the browser window that was active last, by the worker's record", () => {
	const a = { id: 1, type: "normal", ...win("https://a.example/") };
	const b = { id: 2, type: "normal", ...win("https://b.example/", "https://c.example/") };
	const background = { id: 3, type: "normal", ...win("https://new.example/") };
	const popout = { id: 4, type: "popup", ...win(PAGE + "?popout=true") };
	const ownTab = { id: 5, type: "normal", ...win(PAGE) };
	const all = [background, popout, ownTab, b, a];
	// the pop-out window was active last of all, then Tab Manager Plus's own tab, then b
	const record = new Map([[1, 100], [2, 300], [4, 500], [5, 400]]);
	assert.equal(lastActiveBrowserWindow(all, record, PAGE), b);
	// a window opened in the background has no record: never picked, whatever its place in the list
	assert.equal(lastActiveBrowserWindow([background, popout], record, PAGE), undefined);
	// no record at all: no guess
	assert.equal(lastActiveBrowserWindow(all, new Map(), PAGE), undefined);
	assert.equal(lastActiveBrowserWindow([], record, PAGE), undefined);
});

test("the window count goes with the tab count (#258)", () => {
	const tabs = [
		{ windowId: 1, url: "https://a.example/" }, { windowId: 1, url: "https://b.example/" },
		{ windowId: 2, url: PAGE + "?popout=true" },
		{ windowId: 3, url: PAGE }, { windowId: 3, url: "https://c.example/" },
	];
	assert.equal(countedWindows(countedTabList(tabs, PAGE, true)), 2);
	assert.equal(countedWindows(countedTabList(tabs, PAGE, false)), 3);
	assert.equal(countedWindows([]), 0);
	assert.deepEqual(countedTabList(tabs, PAGE, true).map((t) => t.windowId), [1, 1, 3, 3]);
});

test("the window the badge counts: the focused normal window, never the own window (#258)", () => {
	assert.equal(focusedBrowserWindow({ id: 4, type: "normal", tabs: [{ url: "https://a.example/" }] }, PAGE), 4);
	// Firefox answers with the pop-out window: ask the record of active windows
	assert.equal(focusedBrowserWindow({ id: 5, type: "popup", tabs: [{ url: PAGE + "?popout=true" }] }, PAGE), undefined);
	// the own tab alone in a normal window
	assert.equal(focusedBrowserWindow({ id: 6, type: "normal", tabs: [{ url: PAGE }] }, PAGE), undefined);
	assert.equal(focusedBrowserWindow(undefined, PAGE), undefined);
	assert.equal(focusedBrowserWindow({ type: "normal", tabs: [] }, PAGE), undefined);
});

test("the icon counts as before by default (#258)", () => {
	const settings = readFileSync(new URL("../src/helpers/settings.ts", import.meta.url), "utf8");
	assert.match(settings, /^	badgeScope: "all",?$/m);
	assert.match(settings, /^	badgeWindows: false,?$/m);
});
