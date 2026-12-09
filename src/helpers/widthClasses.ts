"use strict";

// The narrow layouts (css/layout/narrow.css, css/components/documentation.css)
// hang off classes on <html> instead of max-width media queries.
//
// Chrome lays an action popup out at 25px wide first, on every frame that
// changes anything. A media query is evaluated at that width too: one that
// matches at the popup's own width and not at 25px (or the other way round)
// switches on and off twice per frame, and each switch restyles and lays out
// the whole popup (all of its elements: 40 ms+ per pass with ~200 tabs). The
// queries started at 100px, which kept a popup WIDER than their range quiet;
// a popup inside it (the width setting at 540px or less, or a wider popup
// shown smaller at browser zoom or high display scaling, #297) still paid it
// on every frame, while opening and on every hover.
//
// These classes follow the window's width like the queries did, but a width
// under MIN_REAL_WIDTH (that sizing pass) leaves them as they are, so they
// never switch back and forth.

// "upto-450" on <html> where the page is at most 450px wide, and so on
export const WIDTH_STEPS = [199, 313, 450, 540] as const;
// no real popup, sidebar or tab is narrower than this
export const MIN_REAL_WIDTH = 100;

export function widthClass(step : number) : string {
	return "upto-" + step;
}

/** The width classes a page this wide has, or null for a width that is not a real one (Chrome's sizing pass). */
export function widthClasses(width : number) : string[] | null {
	if (!(width >= MIN_REAL_WIDTH)) return null;
	return WIDTH_STEPS.filter((step) => width <= step).map(widthClass);
}

interface WidthTarget {
	innerWidth : number;
	addEventListener(type : "resize", listener : () => void) : void;
}

/** Sets the classes on `root` now and on every resize. Once per page; later calls do nothing. */
export function trackWidthClasses(root : HTMLElement = document.documentElement, win : WidthTarget = window) : void {
	const flagged = root as HTMLElement & { widthClassesTracked? : boolean };
	if (flagged.widthClassesTracked) return;
	flagged.widthClassesTracked = true;
	let last = "";
	const apply = () => {
		const want = widthClasses(win.innerWidth);
		if (!want) return;
		const key = want.join(" ");
		if (key === last) return;
		last = key;
		for (const step of WIDTH_STEPS) root.classList.toggle(widthClass(step), want.includes(widthClass(step)));
	};
	apply();
	win.addEventListener("resize", apply);
}
