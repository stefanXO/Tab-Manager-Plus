"use strict";

// The browser action popup has no size of its own until the body has one, so
// the popup's size comes from the settings (tabWidth x tabHeight).

// what the settings ask for; 0 until they are known
let requested = { width: 0, height: 0 };
let listening = false;

// keeps the panel this far away from the screen edge
const SCREEN_MARGIN = 8;
// never shrink below this: a panel that is still being laid out can report tiny sizes
const MIN_ROOM = 300;
// the widest action popup Chrome shows
const CHROME_POPUP_MAX_WIDTH = 800;
// Chrome lays an action popup out 25px wide (less when zoomed) before every
// frame: a viewport under this is that pass, not the popup's size
const MIN_VIEWPORT_WIDTH = 100;

// the options' ranges (SETTING_RULES): older versions stored unclamped values
export function clampPopupSize(width : number, height : number) : { width : number, height : number } {
	const clamp = (n : number, min : number, max : number) => Math.min(Math.max(n, min), max);
	return { width: clamp(width, 450, 800), height: clamp(height, 400, 600) };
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
		const room = roomOnScreen();
		if (room.height >= MIN_ROOM && room.height < height) {
			height = room.height;
			capped = true;
		}
		if (room.width >= MIN_ROOM) width = Math.min(width, room.width);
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
	let minHeight = parseInt(body.height) || 0;
	if (minHeight < 300) {
		minHeight = 400;
	} else {
		minHeight++;
		if (minHeight > 600) minHeight = 600;
		// a min-height past the screen would undo the cap
		if (capped) minHeight = height;
	}
	body.minHeight = minHeight + "px";
}

// space from the popup's top-left corner to the bottom-right of the screen, in
// CSS pixels; 0 while Firefox has not placed the panel yet
function roomOnScreen() : { width : number, height : number } {
	const win = window as Window & { mozInnerScreenX? : number, mozInnerScreenY? : number };
	const scr = screen as Screen & { availLeft? : number, availTop? : number };
	if (!win.mozInnerScreenY || !win.mozInnerScreenX) return { width: 0, height: 0 };
	return {
		width: Math.floor((scr.availLeft || 0) + scr.availWidth - win.mozInnerScreenX - SCREEN_MARGIN),
		height: Math.floor((scr.availTop || 0) + scr.availHeight - win.mozInnerScreenY - SCREEN_MARGIN),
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
