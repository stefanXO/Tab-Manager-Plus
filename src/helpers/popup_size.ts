"use strict";

// The browser action popup has no size of its own until the body has one, so
// the popup's size comes from the settings (tabWidth x tabHeight).

// what the settings ask for; 0 until they are known
let requested = { width: 0, height: 0 };
let listening = false;

// keeps the panel this far away from the screen edge
const SCREEN_MARGIN = 8;
// Firefox shows a panel at most about 26px narrower than the screen, and the
// panel's own edge takes 10px of that: a wider page is cut off at the right
const SCREEN_INSET_X = 40;
// never shrink below this: a panel that is still being laid out can report tiny sizes
const MIN_ROOM = 300;
// In height the limit is lower: a small screen at high display scaling
// (1366x768 at 250%) leaves about 240px under the toolbar, and the page was
// left 600 high in a panel cut off there. The header, the bottom bar and a row
// of tabs need about this much. The width keeps the higher limit: a panel that
// opens to the left moves as it gets narrower, so its room depends on its width
const MIN_ROOM_HEIGHT = 120;
// the widest action popup Chrome shows
const CHROME_POPUP_MAX_WIDTH = 800;
// Chrome lays an action popup out 25px wide (less when zoomed) before every
// frame: a viewport under this is that pass, not the popup's size
const MIN_VIEWPORT_WIDTH = 100;

// The popup height setting's range: the options' number field, a settings
// file (SETTING_RULES), the stored value and the pop-out window's first size.
// 200 is about the header, the bottom bar and a row of tabs (#254); Chrome
// shows an action popup at most 600 high.
export const POPUP_MIN_HEIGHT = 200;
export const POPUP_MAX_HEIGHT = 600;
// Below this height the popup's list leaves the header out and shows the
// options button at the end of the bottom bar instead: at 200 the header
// took a quarter of the popup. The bottom bar stays: it holds the search box.
export const SHORT_POPUP_HEIGHT = 300;
export function hidesTopBar(height : number) : boolean {
	return height > 0 && height < SHORT_POPUP_HEIGHT;
}
// before the settings are known the page keeps the 400 it always had
const UNKNOWN_MIN_HEIGHT = 400;

// the options' ranges (SETTING_RULES): older versions stored unclamped values
export function clampPopupSize(width : number, height : number) : { width : number, height : number } {
	const clamp = (n : number, min : number, max : number) => Math.min(Math.max(n, min), max);
	return { width: clamp(width, 450, 800), height: clamp(height, POPUP_MIN_HEIGHT, POPUP_MAX_HEIGHT) };
}

// The page's min-height, which Chrome sizes the action popup by: a pixel more
// than the height asked for (never past Chrome's 600), exactly the room where
// Firefox's panel was capped to the screen, the old 400 while nothing is known
export function pageMinHeight(height : number, capped : boolean) : number {
	if (capped) return height;
	if (!(height > 0)) return UNKNOWN_MIN_HEIGHT;
	return Math.min(height + 1, POPUP_MAX_HEIGHT);
}

// The width of the frame's fixed parts in Chrome's action popup (--popup-width,
// css/layout/frame.css): the popup's own width, or the viewport's where Chrome
// shows the popup smaller than that. Chrome shows a popup at most 800x600 px
// of the screen, so browser zoom shrinks it (150%: 533x400 CSS px), and so
// does a screen without the room (high display scaling). The page keeps its
// size and the frame follows the viewport: the header's buttons, the bottom
// bar and the list's scrollbar stay in view (#297). One pixel short is the
// rounding of fractional display scaling, not a smaller popup.
export function frameWidth(requested : number, viewport : number) : number {
	if (!(viewport >= MIN_VIEWPORT_WIDTH)) return requested;
	if (viewport + 1 >= requested) return requested;
	return Math.floor(viewport);
}

// Whether a `resize` event brought another size than the page had before.
// Firefox's toolbar popup measures its page again after every change of the
// DOM, and each time fires `resize` at the size it already has; Chrome's
// sizing pass (under MIN_VIEWPORT_WIDTH) is not a size either.
export function sizeChanged(before : { width : number, height : number }, now : { width : number, height : number }) : boolean {
	if (!(now.width >= MIN_VIEWPORT_WIDTH)) return false;
	return now.width !== before.width || now.height !== before.height;
}

// Firefox: the popup's size capped to the room the screen has for it (0 while
// the panel is not placed yet). Firefox keeps the panel at the page's size
// even where that runs off the screen, and cuts it there.
export function capToRoom(width : number, height : number, room : { width : number, height : number }) : { width : number, height : number, capped : boolean } {
	let capped = false;
	if (room.height >= MIN_ROOM_HEIGHT && room.height < height) {
		height = room.height;
		capped = true;
	}
	if (room.width >= MIN_ROOM) width = Math.min(width, room.width);
	return { width, height, capped };
}

export function sizePopup(width : number, height : number) {
	if (width > 0 && height > 0) ({ width, height } = clampPopupSize(width, height));
	if (width > 0 && height > 0) requested = { width, height };
	apply();
	if (!listening) {
		// Firefox: the panel's position on screen is only known once it is shown.
		// Chrome: so is the size it shows the popup at (frameWidth)
		listening = true;
		window.addEventListener("resize", apply);
	}
}

function apply() {
	let { width, height } = requested;
	let capped = false;
	if (IS_FIREFOX && width > 0) {
		// Firefox keeps the panel at the page's size even where that runs off the
		// screen (a short screen, or high display scaling), so the page has to fit
		// the room between the panel's top and the bottom of the screen itself
		({ width, height, capped } = capToRoom(width, height, roomOnScreen()));
	}

	const body = document.body.style;
	if (width > 0) {
		body.width = width + "px";
		body.height = height + "px";
	}
	// Chrome's action popup: the frame's fixed parts take this width instead of
	// the viewport's (css/layout/frame.css), so Chrome's sizing pass at 25px
	// wide, run on every frame that changes anything, does not lay every tile
	// out again. Chrome shows a popup at most 800px wide (the setting's range
	// is 450-800), and narrower when zoomed or short of room: frameWidth.
	// The body keeps the size the settings ask for, whatever the viewport is:
	// it is what Chrome sizes the popup by, and a size that followed the
	// viewport back could make the two chase each other.
	if (!IS_FIREFOX && width > 0) {
		const root = document.documentElement.style;
		root.setProperty("--popup-width", frameWidth(Math.min(Math.max(width, 450), CHROME_POPUP_MAX_WIDTH), window.innerWidth) + "px");
		// the page's own scrollbars go (css/layout/frame.css)
		document.documentElement.classList.add("action-popup");
	}
	// a min-height past the screen would undo the Firefox cap
	const minHeight = pageMinHeight(capped ? height : parseInt(body.height) || 0, capped);
	body.minHeight = minHeight + "px";
	// the stylesheet's 400px minimum of the page (css/layout/frame.css) too,
	// where the cap or a shorter setting (down to 200, #254) asks for less
	const below = capped || minHeight < UNKNOWN_MIN_HEIGHT;
	document.documentElement.style.minHeight = below ? minHeight + "px" : "";
}

// space from the popup's top-left corner to the bottom-right of the screen, in
// CSS pixels; 0 while Firefox has not placed the panel yet
function roomOnScreen() : { width : number, height : number } {
	const win = window as Window & { mozInnerScreenX? : number, mozInnerScreenY? : number };
	const scr = screen as Screen & { availLeft? : number, availTop? : number };
	if (!win.mozInnerScreenY || !win.mozInnerScreenX) return { width: 0, height: 0 };
	return roomFrom({ left: scr.availLeft || 0, top: scr.availTop || 0, width: scr.availWidth, height: scr.availHeight }, win.mozInnerScreenX, win.mozInnerScreenY);
}

// the room for a page whose top-left corner is at x, y on a screen with this
// usable area. Sideways also never more than the screen's width less
// SCREEN_INSET_X, wherever the panel is: that limit does not depend on the
// panel's position, which moves when a panel that opens to the left gets
// narrower (a margin taken off the position alone made the two chase each
// other, down to a sliver)
export function roomFrom(avail : { left : number, top : number, width : number, height : number }, x : number, y : number) : { width : number, height : number } {
	return {
		width: Math.floor(Math.min(avail.left + avail.width - x - SCREEN_MARGIN, avail.width - SCREEN_INSET_X)),
		height: Math.floor(avail.top + avail.height - y - SCREEN_MARGIN),
	};
}

// The monitor the popup is on (its usable area, screen.avail*), sent to the
// background, which has no screen: restored windows are placed on it, and on
// Firefox it is the monitor "Minimize inactive windows" acts on.
export function popupScreen() : { left : number, top : number, width : number, height : number } {
	const scr = screen as Screen & { availLeft? : number, availTop? : number };
	return {
		left: scr.availLeft || 0,
		top: scr.availTop || 0,
		width: scr.availWidth,
		height: scr.availHeight
	};
}
