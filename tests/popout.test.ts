import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { POPOUT_FRAME_HEIGHT, POPOUT_FRAME_WIDTH, isPopoutSearch, isPopoutUrl, fitToPopupSize, monitorsToJudgeBy, openMode, openModeSettings, placeVisible, popoutCreate, popoutSize, popoutUrl, pullOnScreen, samePlace, visibleShare } from "../src/helpers/popout.ts";

const PAGE = "chrome-extension://abcdefghijklmnop/popup.html";

test("the pop-out window's url is the popup page with its own query", () => {
	assert.equal(popoutUrl(PAGE), PAGE + "?popout=true");
});

test("only the pop-out window's page counts as the pop-out", () => {
	assert.equal(isPopoutUrl(PAGE + "?popout=true", PAGE), true);
	assert.equal(isPopoutUrl(PAGE + "?popout=true#x", PAGE), true);
	// the own tab, the action popup, the sidebar, another page, no url (incognito)
	assert.equal(isPopoutUrl(PAGE, PAGE), false);
	assert.equal(isPopoutUrl(PAGE + "?popup=true", PAGE), false);
	assert.equal(isPopoutUrl(PAGE + "?panel=true", PAGE), false);
	assert.equal(isPopoutUrl("https://example.com/popup.html?popout=true", PAGE), false);
	assert.equal(isPopoutUrl(undefined, PAGE), false);
	assert.equal(isPopoutUrl("", PAGE), false);
});

test("the page knows from its query that it is the pop-out window", () => {
	assert.equal(isPopoutSearch("?popout=true"), true);
	assert.equal(isPopoutSearch("?popup=true"), false);
	assert.equal(isPopoutSearch("?panel=true"), false);
	assert.equal(isPopoutSearch(""), false);
});

test("the window is as large as the popup is set to, plus its frame", () => {
	assert.deepEqual(popoutSize(800, 600), { width: 800 + POPOUT_FRAME_WIDTH, height: 600 + POPOUT_FRAME_HEIGHT });
	assert.deepEqual(popoutSize(450, 400), { width: 450 + POPOUT_FRAME_WIDTH, height: 400 + POPOUT_FRAME_HEIGHT });
});

test("a broken size setting still gives a usable window", () => {
	assert.deepEqual(popoutSize(NaN, undefined), { width: 800 + POPOUT_FRAME_WIDTH, height: 600 + POPOUT_FRAME_HEIGHT });
	assert.deepEqual(popoutSize(10, 10), { width: 450 + POPOUT_FRAME_WIDTH, height: 400 + POPOUT_FRAME_HEIGHT });
	assert.deepEqual(popoutSize("700", 500.4), { width: 800 + POPOUT_FRAME_WIDTH, height: 500 + POPOUT_FRAME_HEIGHT });
});

test("the pop-out button shows in the action popup only, and the worker opens the window", () => {
	const view = readFileSync(new URL("../src/popup/views/TabManager.tsx", import.meta.url), "utf8");
	assert.match(view, /\{window\.inPopup && <div\s+className="icon windowaction popout"/);
	assert.match(view, /command: S\.open_popout/);
	const worker = readFileSync(new URL("../src/service_worker/background/actions.ts", import.meta.url), "utf8");
	assert.match(worker, /case S\.open_popout:\s+return openPopout\(request\.screen, request\.displays\);/);
	const open = readFileSync(new URL("../src/service_worker/ui/open.ts", import.meta.url), "utf8");
	assert.match(open, /type: "popup"/);
});

// ---- where the window was ----
const MAIN = { left: 0, top: 0, width: 1920, height: 1040 };
const SIDE = { left: 1920, top: 0, width: 2560, height: 1400 };
const FRESH = { width: 800 + POPOUT_FRAME_WIDTH, height: 600 + POPOUT_FRAME_HEIGHT };

test("how much of a window is on the displays", () => {
	assert.equal(visibleShare({ left: 100, top: 100, width: 400, height: 400 }, [MAIN]), 1);
	assert.equal(visibleShare({ left: -200, top: 100, width: 400, height: 400 }, [MAIN]), 0.5);
	assert.equal(visibleShare({ left: 2000, top: 100, width: 400, height: 400 }, [MAIN]), 0);
	// across two monitors: both parts count
	assert.equal(visibleShare({ left: 1720, top: 100, width: 400, height: 400 }, [MAIN, SIDE]), 1);
	assert.equal(visibleShare({ left: 0, top: 0, width: 0, height: 400 }, [MAIN]), 0);
});

test("a place counts while half the window and its title bar are on a display", () => {
	assert.equal(placeVisible({ left: 100, top: 100, width: 400, height: 400 }, [MAIN]), true);
	assert.equal(placeVisible({ left: 2500, top: 300, width: 500, height: 600 }, [MAIN, SIDE]), true);
	// the monitor on the right is gone
	assert.equal(placeVisible({ left: 2500, top: 300, width: 500, height: 600 }, [MAIN]), false);
	// mostly visible, but the title bar is above the screen: cannot be grabbed
	assert.equal(placeVisible({ left: 100, top: -40, width: 400, height: 400 }, [MAIN]), false);
	// a third visible
	assert.equal(placeVisible({ left: 1920 - 150, top: 100, width: 450, height: 400 }, [MAIN]), false);
});

test("the window opens where it was, at the size it had", () => {
	const saved = { left: 2500, top: 300, width: 500, height: 700 };
	assert.deepEqual(popoutCreate(saved, [MAIN, SIDE], 800, 600), saved);
	assert.deepEqual(popoutCreate({ left: 10.4, top: 20.6, width: 500.2, height: 700 }, [MAIN], 800, 600), { left: 10, top: 21, width: 500, height: 700 });
});

test("a monitor was unplugged: the place is dropped, the size stays", () => {
	const saved = { left: 2500, top: 300, width: 500, height: 700 };
	assert.deepEqual(popoutCreate(saved, [MAIN], 800, 600), { width: 500, height: 700 });
	// larger than what is left: capped
	assert.deepEqual(popoutCreate({ left: 2000, top: 0, width: 2400, height: 1300 }, [MAIN], 800, 600), { width: 1920, height: 1040 });
});

test("nothing remembered, or rubbish in storage: the popup size, placed by the browser", () => {
	for (const saved of [null, undefined, "x", 5, {}, { left: 0, top: 0, width: 50, height: 50 }, { left: NaN, top: 0, width: 500, height: 500 }, { left: "1", top: 0, width: 500, height: 500 }]) {
		assert.deepEqual(popoutCreate(saved, [MAIN], 800, 600), FRESH);
	}
});

test("no monitor known: the saved place is tried as it is", () => {
	const saved = { left: 2500, top: 300, width: 500, height: 700 };
	assert.deepEqual(popoutCreate(saved, [], 800, 600), saved);
});

test("the page pulls a window that is off its screen back onto it", () => {
	assert.equal(pullOnScreen({ left: 100, top: 100, width: 500, height: 700 }, MAIN), null);
	// across two stacked monitors, fully visible: whichever of them the page is told, it stays
	const UPPER = { left: 0, top: 0, width: 1920, height: 1080 }, LOWER = { left: 0, top: 1080, width: 1920, height: 1080 };
	assert.equal(pullOnScreen({ left: 100, top: 1000, width: 800, height: 600 }, LOWER), null);
	assert.equal(pullOnScreen({ left: 100, top: 1000, width: 800, height: 600 }, UPPER), null);
	// a sliver on the screen (under a tenth): pulled
	assert.deepEqual(pullOnScreen({ left: 1900, top: 300, width: 500, height: 700 }, MAIN), { left: 1420, top: 300, width: 500, height: 700 });
	assert.deepEqual(pullOnScreen({ left: 2500, top: 300, width: 500, height: 700 }, MAIN), { left: 1420, top: 300, width: 500, height: 700 });
	assert.deepEqual(pullOnScreen({ left: -3000, top: -2000, width: 2400, height: 1300 }, MAIN), { left: 0, top: 0, width: 1920, height: 1040 });
	// half on the screen, title bar on it: left where the user put it
	assert.equal(pullOnScreen({ left: -200, top: 100, width: 500, height: 700 }, MAIN), null);
	assert.equal(pullOnScreen({ left: 0, top: 0, width: 500, height: 700 }, { left: 0, top: 0, width: 0, height: 0 }), null);
});

// ---- what the toolbar icon opens ----
test("the two stored switches as one choice", () => {
	assert.equal(openMode(false, false), "popup");
	assert.equal(openMode(true, false), "tab");
	assert.equal(openMode(false, true), "window");
	// both on (a settings file): the window wins
	assert.equal(openMode(true, true), "window");
	assert.equal(openMode(undefined, "true"), "popup");
	for (const mode of ["popup", "tab", "window"] as const) {
		const s = openModeSettings(mode);
		assert.equal(openMode(s.openInOwnTab, s.openInOwnWindow), mode);
		assert.ok(!(s.openInOwnTab && s.openInOwnWindow));
	}
});

test("the icon, the popup and the menu all bring an open pop-out window to the front", () => {
	const open = readFileSync(new URL("../src/service_worker/ui/open.ts", import.meta.url), "utf8");
	assert.match(open, /onClicked\.addListener\(iconClicked\)/);
	assert.match(open, /const popout = tabs\.find\(\(tab\) => isPopoutUrl/);
	const popup = readFileSync(new URL("../src/popup/popup.tsx", import.meta.url), "utf8");
	assert.match(popup, /const popout = tabs\.find\(\(tab\) => isPopoutUrl/);
	// in the popup the pop-out window goes before an own tab
	assert.ok(popup.indexOf("const popout = tabs.find") < popup.indexOf("const own = tabs"));
	const menu = readFileSync(new URL("../src/service_worker/ui/context_menus.ts", import.meta.url), "utf8");
	assert.match(menu, /case S\.open_in_own_window:\s+await openPopout\(\);/);
});

test("a first-time window is resized so that its page is the popup size", () => {
	// Chrome on macOS: a popup-type window has 88 px of title and address bar, no side frame
	assert.deepEqual(fitToPopupSize({ width: 816, height: 640 }, { width: 816, height: 552 }, 1, 800, 600), { width: 800, height: 688 });
	// Windows at fractional scaling: 12 x 35
	assert.deepEqual(fitToPopupSize({ width: 817, height: 642 }, { width: 805, height: 607 }, 1, 800, 600), { width: 812, height: 635 });
	// at 150% page zoom the viewport is smaller in CSS px; the frame is the same
	assert.deepEqual(fitToPopupSize({ width: 816, height: 640 }, { width: 544, height: 368 }, 1.5, 800, 600), { width: 800, height: 688 });
	// fits already
	assert.equal(fitToPopupSize({ width: 800, height: 688 }, { width: 800, height: 600 }, 1, 800, 600), null);
	// numbers that make no sense: left alone
	assert.equal(fitToPopupSize({ width: 816, height: 640 }, { width: 900, height: 552 }, 1, 800, 600), null);
	assert.equal(fitToPopupSize({ width: 816, height: 640 }, { width: 0, height: 0 }, 1, 800, 600), null);
	assert.equal(fitToPopupSize({ width: 816, height: 640 }, { width: 816, height: 552 }, 0, 800, 600), null);
});

// ---- review of PR #322 ----
test("a saved place is judged only by a complete monitor list", () => {
	// with the monitor permission the list is every monitor
	assert.deepEqual(monitorsToJudgeBy(true, [MAIN, SIDE]), [MAIN, SIDE]);
	// without it (or in Firefox, null) the list is the popup's one monitor: not used
	assert.deepEqual(monitorsToJudgeBy(false, [MAIN]), []);
	assert.deepEqual(monitorsToJudgeBy(null, [MAIN]), []);
	// so a window saved on the second monitor, opened from a popup on the first, keeps its place
	const saved = { left: 2500, top: 300, width: 500, height: 700 };
	assert.deepEqual(popoutCreate(saved, monitorsToJudgeBy(false, [MAIN]), 800, 600), saved);
	assert.deepEqual(popoutCreate(saved, monitorsToJudgeBy(true, [MAIN]), 800, 600), { width: 500, height: 700 });
});

test("two requests at once open one window, and an imported hide option refreshes the badge", () => {
	const open = readFileSync(new URL("../src/service_worker/ui/open.ts", import.meta.url), "utf8");
	assert.match(open, /if \(!opening\) opening = showOrCreatePopout\(screen, sent\)\.finally/);
	assert.match(open, /monitorsToJudgeBy\(own\.error \? false : own\.permission/);
	const options = readFileSync(new URL("../src/popup/views/TabOptions.tsx", import.meta.url), "utf8");
	assert.match(options, /"badge" in plan\.values \|\| "hideOwnWindow" in plan\.values/);
});

test("the pop-out window has no minimum height (a short window gets no page scrollbar)", () => {
	const css = readFileSync(new URL("../css/layout/frame.css", import.meta.url), "utf8");
	assert.match(css, /html\.popout-window, html\.popout-window body \{\s+min-height: 0;/);
	const popup = readFileSync(new URL("../src/popup/popup.tsx", import.meta.url), "utf8");
	assert.match(popup, /if \(window\.inPopout\) document\.documentElement\.classList\.add\("popout-window"\)/);
});

// ---- second review of PR #322 ----
test("the same place but for rounding", () => {
	const a = { left: 2053, top: -952, width: 626, height: 577 };
	assert.equal(samePlace(a, { ...a, width: 628, height: 579 }), true);
	assert.equal(samePlace(a, { ...a, left: 2060 }), false);
	assert.equal(samePlace(a, { ...a, height: 600 }), false);
});

test("the page saves the first place that holds still, but not a rounding of the stored one", () => {
	const page = readFileSync(new URL("../src/popup/popoutBounds.ts", import.meta.url), "utf8");
	assert.match(page, /let saved = "", seen = sig\(\);/);
	assert.match(page, /samePlace\(w\.bounds, was as Bounds\)\) return;/);
});
