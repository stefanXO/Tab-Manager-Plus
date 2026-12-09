"use strict";

import {usableBounds} from "./geometry.ts";
import type {Bounds} from "./geometry.ts";
import {POPUP_MIN_HEIGHT} from "./popup_size.ts";

// The pop-out window: Tab Manager Plus in a small window of its own (the
// header's pop-out button), which stays open while you work with your tabs.
// The same page as the popup and the own tab, told apart by its query.

export const POPOUT_QUERY = "?popout=true";

// the popup's size settings give the window's size; the action popup's own
// limits (450..800 x 200..600) do not bind a window, but they are a sane size
export const POPOUT_MIN_WIDTH = 450;
export const POPOUT_MIN_HEIGHT = POPUP_MIN_HEIGHT;
// room for the window's own frame and title bar, so that the page inside is
// about as large as the popup was (the real frame differs per system)
export const POPOUT_FRAME_WIDTH = 16;
export const POPOUT_FRAME_HEIGHT = 40;

export function popoutUrl(page : string) : string {
	return page + POPOUT_QUERY;
}

// is this tab the pop-out window's page? `page` is the extension's popup.html url
export function isPopoutUrl(url : string | undefined, page : string) : boolean {
	return !!url && url.startsWith(popoutUrl(page));
}

export function isPopoutSearch(search : string) : boolean {
	return search === POPOUT_QUERY || search.indexOf(POPOUT_QUERY + "&") === 0;
}

// added to the popup's url when it was asked for by name ("Open popup" in
// the icon's menu): it stays, also while the pop-out window is open
export const POPUP_ASKED = "&asked=1";
export function popupAsked(search : string) : boolean {
	return search.indexOf(POPUP_ASKED) > -1;
}

// The page's screen in the units of the windows API. window.screen is in CSS
// px, which a browser may scale with the page zoom (Firefox does); a window's
// bounds are not. The window's own width in both units gives the factor.
export function screenInWindowUnits(screen : Bounds, windowWidth : number, outerWidth : number) : Bounds {
	const f = windowWidth / outerWidth;
	if (!(f > 0.2 && f < 5) || Math.abs(f - 1) < 0.02) return screen;
	return { left: Math.round(screen.left * f), top: Math.round(screen.top * f), width: Math.round(screen.width * f), height: Math.round(screen.height * f) };
}

const whole = (value : unknown, fallback : number) : number => {
	const v = typeof value === "number" && isFinite(value) ? Math.round(value) : fallback;
	return v;
};

// the outer size of the pop-out window for the popup size of the settings
export function popoutSize(tabWidth : unknown, tabHeight : unknown) : { width : number, height : number } {
	return {
		width: Math.max(POPOUT_MIN_WIDTH, whole(tabWidth, 800)) + POPOUT_FRAME_WIDTH,
		height: Math.max(POPOUT_MIN_HEIGHT, whole(tabHeight, 600)) + POPOUT_FRAME_HEIGHT,
	};
}

// ---- where the window was ----
// The pop-out window remembers its place and size (the page saves them,
// popup/popoutBounds.ts). It goes back there only while that place can still
// be seen: a monitor may have been unplugged since.

// the share (0..1) of the rectangle that lies on the displays; displays do not overlap
export function visibleShare(b : Bounds, displays : Bounds[]) : number {
	const area = b.width * b.height;
	if (!(area > 0)) return 0;
	let seen = 0;
	for (const d of displays) {
		const w = Math.min(b.left + b.width, d.left + d.width) - Math.max(b.left, d.left);
		const h = Math.min(b.top + b.height, d.top + d.height) - Math.max(b.top, d.top);
		if (w > 0 && h > 0) seen += w * h;
	}
	return Math.min(1, seen / area);
}

// can the window be seen and grabbed there? At least half of it on a display
// (the browsers' own rule for a new window), and the middle of its title bar on one
export function placeVisible(b : Bounds, displays : Bounds[]) : boolean {
	if (visibleShare(b, displays) < 0.5) return false;
	const grip = { left: b.left + b.width / 2, top: b.top + 10 };
	return displays.some((d) => grip.left >= d.left && grip.left < d.left + d.width && grip.top >= d.top && grip.top < d.top + d.height);
}

// The monitors a saved place may be judged by: only a complete list. That is
// what the system.display permission gives (Chrome, once granted). Without
// it the popup knows the one monitor it is on, and a window saved on another
// monitor that is still connected would look gone. So without the permission
// (Firefox always) no list is used: the saved place is tried as it is, and
// the browser and the page see to a place that is off every screen.
export function monitorsToJudgeBy(permission : boolean | null, displays : Bounds[]) : Bounds[] {
	return permission === true ? displays : [];
}

export interface PopoutCreate { width : number, height : number, left? : number, top? : number }

// What the window is created with. `saved`: its bounds of last time (storage,
// so anything). `displays`: every monitor there is now, or an empty list
// when they are not all known (monitorsToJudgeBy). A saved place that is not visible any more is dropped and the
// browser places the window; the saved size stays, capped to the largest
// display. With no display known the saved place is tried as it is: Chrome
// refuses a place that is off every screen (open.ts then asks again without
// it), and the page pulls itself back onto its screen (popoutBounds.ts).
export function popoutCreate(saved : unknown, displays : Bounds[], tabWidth : unknown, tabHeight : unknown) : PopoutCreate {
	const fresh = popoutSize(tabWidth, tabHeight);
	if (!saved || typeof saved !== "object" || !usableBounds(saved as Partial<Bounds>)) return fresh;
	const b = saved as Bounds;
	const box = { left: Math.round(b.left), top: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) };
	if (displays.length === 0) return box;
	if (placeVisible(box, displays)) return box;
	return {
		width: Math.min(box.width, Math.max(...displays.map((d) => d.width))),
		height: Math.min(box.height, Math.max(...displays.map((d) => d.height))),
	};
}

// For the page itself, once it is open: the last resort for a window that is
// off the screen (Firefox, which knows no monitors and refuses no place). The
// page knows one screen only (window.screen, the one that holds most of the
// window), so it must not judge strictly: a window that lies across two
// monitors is fully visible with only a part of it on "its" screen. Only a
// window with next to nothing on that screen (under a tenth) is moved: the
// same size (capped), inside that screen. null: leave it.
export const PULL_BELOW_SHARE = 0.1;
export function pullOnScreen(win : Bounds, screen : Bounds) : Bounds | null {
	if (!usableBounds(win) || !(screen.width > 0 && screen.height > 0)) return null;
	if (visibleShare(win, [screen]) >= PULL_BELOW_SHARE) return null;
	const width = Math.min(win.width, screen.width), height = Math.min(win.height, screen.height);
	return {
		left: Math.round(Math.min(Math.max(win.left, screen.left), screen.left + screen.width - width)),
		top: Math.round(Math.min(Math.max(win.top, screen.top), screen.top + screen.height - height)),
		width: Math.round(width), height: Math.round(height),
	};
}

// Two bounds that are the same but for rounding. At fractional display
// scaling a window reports a size one or two pixels off the one it was
// created with (measured: 435x402 comes back as 436x404). The page does not
// save such a place over the stored one (popup/popoutBounds.ts), or the
// window would grow by the rounding with every open.
export const SAME_PLACE_PX = 4;
export function samePlace(a : Bounds, b : Bounds, px = SAME_PLACE_PX) : boolean {
	return Math.abs(a.left - b.left) <= px && Math.abs(a.top - b.top) <= px && Math.abs(a.width - b.width) <= px && Math.abs(a.height - b.height) <= px;
}

// What the page saves when its window has come to rest (null: nothing).
// - The stored place but for rounding: nothing, as above.
// - Moved, but the size is the stored one but for rounding: the new place
//   with the STORED size. The window reports a pixel or two more than it was
//   created with; saved with every move, that would let it grow move by move.
// - Otherwise (resized, or nothing usable stored): the bounds as they are.
export function boundsToSave(now : Bounds, stored : unknown) : Bounds | null {
	if (!stored || typeof stored !== "object" || !usableBounds(stored as Partial<Bounds>)) return now;
	const was = stored as Bounds;
	if (samePlace(now, was)) return null;
	const sameSize = Math.abs(now.width - was.width) <= SAME_PLACE_PX && Math.abs(now.height - was.height) <= SAME_PLACE_PX;
	return sameSize ? { left: now.left, top: now.top, width: was.width, height: was.height } : now;
}

// A window opened for the first time (nothing remembered) is created at the
// popup size plus a guessed frame, and the frame differs a lot: Chrome on
// macOS gives a popup-type window a title bar and an address bar, 88 px
// together, Windows about 35. So the page measures its real frame once and
// asks for the size that makes the page itself as large as the popup is set
// to. `win`: the window's outer size; `inner`: the page's viewport in CSS px;
// `zoom`: the page zoom (the viewport times the zoom is its size on screen).
// null: it fits already, or the numbers make no sense.
export function fitToPopupSize(win : { width : number, height : number }, inner : { width : number, height : number }, zoom : number, tabWidth : unknown, tabHeight : unknown) : { width : number, height : number } | null {
	if (!(zoom > 0) || !(inner.width > 0 && inner.height > 0)) return null;
	const frameW = win.width - inner.width * zoom, frameH = win.height - inner.height * zoom;
	if (!(frameW >= 0 && frameW <= 120 && frameH >= 0 && frameH <= 250)) return null;
	const want = popoutSize(tabWidth, tabHeight);
	const width = Math.round(want.width - POPOUT_FRAME_WIDTH + frameW), height = Math.round(want.height - POPOUT_FRAME_HEIGHT + frameH);
	if (Math.abs(width - win.width) <= 2 && Math.abs(height - win.height) <= 2) return null;
	return { width, height };
}

// ---- what the toolbar icon opens ----
// Two stored switches (openInOwnTab is as old as 5.x, openInOwnWindow came
// with the pop-out window); the options show them as one choice. Both on
// cannot be chosen there; a settings file may say so: the window wins.
export type OpenMode = "popup" | "tab" | "window";
export function openMode(openInOwnTab : unknown, openInOwnWindow : unknown) : OpenMode {
	return openInOwnWindow === true ? "window" : openInOwnTab === true ? "tab" : "popup";
}
export function openModeSettings(mode : OpenMode) : { openInOwnTab : boolean, openInOwnWindow : boolean } {
	return { openInOwnTab: mode === "tab", openInOwnWindow: mode === "window" };
}

// ---- which tab is the pop-out window, and what to try when it is refused ----
// Shared by the worker (service_worker/ui/open.ts) and the popup (popup/popup.tsx).

// The pop-out window's tab among all tabs: the pop-out page in a popup-type
// window. The same page in a browser window (from the history, a saved
// window restored) is not it, wherever it stands in the list.
export function pickPopout<T extends { url? : string, pendingUrl? : string, windowId? : number }>(tabs : T[], popupWindowIds : Iterable<number | undefined>, page : string) : T | undefined {
	const popups = new Set(popupWindowIds);
	return tabs.find((tab) => isPopoutUrl(tab.url || tab.pendingUrl, page) && tab.windowId !== undefined && popups.has(tab.windowId));
}

// What to ask the browser for, in order, when it refuses: the remembered
// place and size; the same size placed by the browser; the popup's size. A
// step that would ask the same again is left out. `dropped` names what a step
// gave up against the one before it (for the log).
export interface PopoutTry { create : PopoutCreate, dropped : "" | "the saved place" | "the saved size" }
export function popoutTries(place : PopoutCreate, fresh : { width : number, height : number }) : PopoutTry[] {
	const tries : PopoutTry[] = [{ create: place, dropped: "" }];
	if (place.left !== undefined || place.top !== undefined) tries.push({ create: { width: place.width, height: place.height }, dropped: "the saved place" });
	if (place.width !== fresh.width || place.height !== fresh.height) tries.push({ create: { width: fresh.width, height: fresh.height }, dropped: "the saved size" });
	return tries;
}
