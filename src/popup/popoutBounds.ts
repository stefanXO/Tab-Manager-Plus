"use strict";

import * as browser from 'webextension-polyfill';
import * as S from "@strings";
import {popupScreen} from "@helpers/popup_size";
import {fitToPopupSize, pullOnScreen, samePlace, screenInWindowUnits} from "@helpers/popout";
import {usableBounds} from "@helpers/geometry";
import type {Bounds} from "@helpers/geometry";

// The pop-out window's page looks after its window's place:
// - once, when it opens: a window opened for the first time gets the size
//   that makes its page as large as the popup is set to (the window's frame
//   differs per system, helpers/popout.ts fitToPopupSize), and a window that
//   is (nearly) off its screen, because the monitor it was on is gone, comes
//   back onto the screen;
// - then it remembers where it is and how large, for the next time it opens
//   (the worker reads it, service_worker/ui/open.ts openPopout).
// A page gets no event when its window moves, so it looks twice a second and
// saves a place that held still for one look (also the one it opened at). Only a normal window counts:
// not a maximized, minimized or fullscreen one.
// Only in a popup-type window: the same page in a browser window (opened from
// the history, a saved window restored) must not resize that window or save
// its place as the pop-out window's.
export async function watchPopoutBounds(tabWidth : number, tabHeight : number) {
	if ((await browser.windows.getCurrent()).type !== "popup") return;
	const sig = () => [window.screenX, window.screenY, window.outerWidth, window.outerHeight].join();
	const current = async () : Promise<{ id? : number, bounds : Bounds } | null> => {
		const w = await browser.windows.getCurrent();
		if (w.state !== "normal" || !usableBounds(w)) return null;
		return { id: w.id, bounds: { left: w.left, top: w.top, width: w.width, height: w.height } };
	};
	const stored = async () : Promise<unknown> => (await browser.storage.local.get(S.popoutBounds))[S.popoutBounds];
	// not when it is the stored place but for rounding: saving that would
	// let the window grow by the rounding with every open
	const save = async () => {
		const w = await current();
		if (!w) return;
		const was = await stored();
		if (was && typeof was === "object" && usableBounds(was as Partial<Bounds>) && samePlace(w.bounds, was as Bounds)) return;
		await browser.storage.local.set({ [S.popoutBounds]: w.bounds });
	};
	(async () => {
		let w = await current();
		if (!w || w.id === undefined) return;
		// nothing remembered, or nothing usable (rubbish in storage): a first-time window
		const remembered = await stored();
		if (!remembered || typeof remembered !== "object" || !usableBounds(remembered as Partial<Bounds>)) {
			const tab = await browser.tabs.getCurrent();
			const zoom = tab && tab.id !== undefined ? await browser.tabs.getZoom(tab.id) : 1;
			const size = fitToPopupSize(w.bounds, { width: window.innerWidth, height: window.innerHeight }, zoom, tabWidth, tabHeight);
			if (size) {
				await browser.windows.update(w.id, size);
				w = { id: w.id, bounds: { ...w.bounds, ...size } };
			}
		}
		const to = pullOnScreen(w.bounds, screenInWindowUnits(popupScreen(), w.bounds.width, window.outerWidth));
		if (to) await browser.windows.update(w.id, to);
	})().catch((e) => console.error("pop-out window: place check", e));

	// nothing counts as saved yet: the first place that holds still is saved
	// too. A window whose remembered place was refused (a monitor is gone)
	// sits where the browser put it, and that is its place from now on
	let saved = "", seen = sig();
	window.setInterval(() => {
		const now = sig();
		if (now === saved) { seen = now; return; }
		if (now === seen) { saved = now; save().catch((e) => console.error("pop-out window: place not saved", e)); }
		else seen = now;
	}, 500);
}
