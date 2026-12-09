"use strict";
import {trackWidthClasses} from "@helpers/widthClasses";

// Loaded before the popup bundle. Keys typed while the popup is still booting
// (bundle parse, storage reads, first render) would land on the document body
// and be lost, which is what people typing right after the shortcut hit (#122).
// Buffer them here; TabManager calls takeEarlyKeys() once its search box is
// ready and puts the text in there.
const keys : string[] = [];

function onKey(e : KeyboardEvent) {
	if (e.ctrlKey || e.metaKey || e.altKey) return;
	if (e.key === "Backspace") {
		keys.pop();
	} else if (e.key.length === 1) {
		keys.push(e.key);
	}
}
document.addEventListener("keydown", onKey, true);

window.takeEarlyKeys = function () {
	document.removeEventListener("keydown", onKey, true);
	const typed = keys.join("");
	keys.length = 0;
	return typed;
};

// --dpr: device pixels per CSS pixel (display scale x browser zoom). The list
// view's freshness bars (css/layout/view-list.css) round their sizes to whole
// device pixels with it, so the bars and gaps stay even at 125% / 150%.
// Kept current when the zoom or the monitor changes.
function trackDpr() {
	const dpr = window.devicePixelRatio || 1;
	document.documentElement.style.setProperty("--dpr", String(dpr));
	matchMedia("(resolution: " + dpr + "dppx)").addEventListener("change", trackDpr, { once: true });
}
trackDpr();

// the narrow layouts' classes (helpers/widthClasses.ts), before the first frame
trackWidthClasses();

declare global {
	interface Window {
		takeEarlyKeys?: () => string;
	}
}
export {};
