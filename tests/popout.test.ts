import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { POPOUT_FRAME_HEIGHT, POPOUT_FRAME_WIDTH, boundsToSave, isPopoutSearch, isPopoutUrl, fitToPopupSize, monitorsToJudgeBy, openMode, pickPopout, popoutTries, openModeSettings, placeVisible, popoutCreate, popoutSize, popoutUrl, popupAsked, pullOnScreen, samePlace, screenInWindowUnits, visibleShare } from "../src/helpers/popout.ts";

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
	assert.equal(isPopoutSearch("?popout=true&x=1"), true);
	assert.equal(isPopoutSearch("?popout=false"), false);
	assert.equal(isPopoutSearch("?popoutX"), false);
	assert.equal(isPopoutSearch("?popup=true"), false);
	assert.equal(isPopoutSearch("?panel=true"), false);
	assert.equal(isPopoutSearch(""), false);
});

test("the window is as large as the popup is set to, plus its frame", () => {
	assert.deepEqual(popoutSize(800, 600), { width: 800 + POPOUT_FRAME_WIDTH, height: 600 + POPOUT_FRAME_HEIGHT });
	assert.deepEqual(popoutSize(450, 400), { width: 450 + POPOUT_FRAME_WIDTH, height: 400 + POPOUT_FRAME_HEIGHT });
	// #254: a popup set to 200 px high opens a window that short too
	assert.deepEqual(popoutSize(800, 200), { width: 800 + POPOUT_FRAME_WIDTH, height: 200 + POPOUT_FRAME_HEIGHT });
});

test("a broken size setting still gives a usable window", () => {
	assert.deepEqual(popoutSize(NaN, undefined), { width: 800 + POPOUT_FRAME_WIDTH, height: 600 + POPOUT_FRAME_HEIGHT });
	assert.deepEqual(popoutSize(10, 10), { width: 450 + POPOUT_FRAME_WIDTH, height: 200 + POPOUT_FRAME_HEIGHT });
	assert.deepEqual(popoutSize("700", 500.4), { width: 800 + POPOUT_FRAME_WIDTH, height: 500 + POPOUT_FRAME_HEIGHT });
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

test("the same place but for rounding", () => {
	const a = { left: 2053, top: -952, width: 626, height: 577 };
	assert.equal(samePlace(a, { ...a, width: 628, height: 579 }), true);
	assert.equal(samePlace(a, { ...a, left: 2060 }), false);
	assert.equal(samePlace(a, { ...a, height: 600 }), false);
});

// ---- adversarial review of PR #322 ----
test("a popup asked for by name carries a mark, and is still the popup", () => {
	assert.equal(popupAsked("?popup=true&asked=1"), true);
	assert.equal(popupAsked("?popup=true"), false);
	assert.equal(isPopoutSearch("?popup=true&asked=1"), false);
});

test("the page's screen in the units of the windows API", () => {
	// no page zoom: the window's width is the same in both, the screen is left as it is
	assert.deepEqual(screenInWindowUnits(MAIN, 800, 800), MAIN);
	assert.deepEqual(screenInWindowUnits(MAIN, 800, 795), MAIN);
	// 150% zoom where the browser scales the screen with it: 1920 reads as 1280
	assert.deepEqual(screenInWindowUnits({ left: 0, top: 0, width: 1280, height: 693 }, 900, 600), { left: 0, top: 0, width: 1920, height: 1040 });
	// so a window at the right of the real screen is not taken for off the screen
	const zoomed = { left: 0, top: 0, width: 1280, height: 693 };
	const win = { left: 1500, top: 100, width: 400, height: 500 };
	assert.notEqual(pullOnScreen(win, zoomed), null);
	assert.equal(pullOnScreen(win, screenInWindowUnits(zoomed, 400, 400 / 1.5)), null);
	// numbers that make no sense: left as it is
	assert.deepEqual(screenInWindowUnits(MAIN, 800, 0), MAIN);
});

test("a remembered size larger than the screens: the place goes, the size is capped when the monitors are known", () => {
	const huge = { left: 100, top: 100, width: 2800, height: 1600 };
	const LAPTOP = { left: 0, top: 0, width: 1366, height: 728 };
	assert.deepEqual(popoutCreate(huge, [LAPTOP], 800, 600), { width: 1366, height: 728 });
	// not known: tried as it is; the worker then falls back to the popup size (open.ts)
	assert.deepEqual(popoutCreate(huge, [], 800, 600), huge);
});

// ---- second adversarial review of PR #322 ----
test("the pop-out window's tab is the pop-out page in a popup-type window, wherever it stands", () => {
	const stray = { id: 1, windowId: 10, url: PAGE + "?popout=true" };
	const real = { id: 2, windowId: 20, url: PAGE + "?popout=true" };
	const own = { id: 3, windowId: 10, url: PAGE };
	const other = { id: 4, windowId: 30, url: "https://example.com/" };
	// window 20 and 30 are popup-type windows (30: another extension's)
	assert.equal(pickPopout([stray, own, other, real], [20, 30], PAGE), real);
	assert.equal(pickPopout([real, stray], [20], PAGE), real);
	// only the stray page: there is no pop-out window
	assert.equal(pickPopout([stray, own, other], [20, 30], PAGE), undefined);
	assert.equal(pickPopout([stray], [], PAGE), undefined);
	// still loading
	assert.deepEqual(pickPopout([{ windowId: 20, pendingUrl: PAGE + "?popout=true" }], [20], PAGE), { windowId: 20, pendingUrl: PAGE + "?popout=true" });
	assert.equal(pickPopout([{ url: PAGE + "?popout=true" }], [undefined], PAGE), undefined);
});

test("what is asked for when the browser refuses, step by step", () => {
	const fresh = { width: 816, height: 640 };
	// a remembered place and size: without the place, then the popup size
	assert.deepEqual(popoutTries({ left: 2500, top: 300, width: 500, height: 700 }, fresh), [
		{ create: { left: 2500, top: 300, width: 500, height: 700 }, dropped: "" },
		{ create: { width: 500, height: 700 }, dropped: "the saved place" },
		{ create: fresh, dropped: "the saved size" },
	]);
	// a remembered size without a place (its monitor is gone): the next step drops the size, and says so
	assert.deepEqual(popoutTries({ width: 500, height: 700 }, fresh), [
		{ create: { width: 500, height: 700 }, dropped: "" },
		{ create: fresh, dropped: "the saved size" },
	]);
	// nothing remembered: one try
	assert.deepEqual(popoutTries(fresh, fresh), [{ create: fresh, dropped: "" }]);
	// a remembered place at the popup's size: no third step
	assert.equal(popoutTries({ left: 10, top: 10, ...fresh }, fresh).length, 2);
});

// ---- third adversarial review of PR #322 ----
test("what the page saves when its window has come to rest", () => {
	const stored = { left: 53, top: 262, width: 435, height: 402 };
	// reopened, untouched: the browser reports a pixel or two more. Nothing is saved
	assert.equal(boundsToSave({ left: 53, top: 262, width: 436, height: 404 }, stored), null);
	// moved: the new place, with the stored size, not the rounded-up one
	assert.deepEqual(boundsToSave({ left: 300, top: 120, width: 436, height: 404 }, stored), { left: 300, top: 120, width: 435, height: 402 });
	// so ten moves later the size is still the stored one
	let s = stored;
	for (let i = 1; i <= 10; i++) s = boundsToSave({ left: 53 + 40 * i, top: 262, width: s.width + 1, height: s.height + 2 }, s)!;
	assert.deepEqual([s.width, s.height], [435, 402]);
	// resized on purpose: saved as it is
	assert.deepEqual(boundsToSave({ left: 53, top: 262, width: 700, height: 402 }, stored), { left: 53, top: 262, width: 700, height: 402 });
	// nothing usable stored: saved as it is
	const now = { left: 10, top: 10, width: 500, height: 400 };
	assert.deepEqual(boundsToSave(now, null), now);
	assert.deepEqual(boundsToSave(now, {}), now);
});
