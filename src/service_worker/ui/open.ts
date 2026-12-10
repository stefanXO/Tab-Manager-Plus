"use strict";

import {getLocalStorage, getLocalStorageMap} from "@helpers/storage";
import {lastActiveBrowserWindow} from "@helpers/ownWindow";
import {globalTabsActive, tabsActiveLoaded} from '@context';
import {focusOnTabAndWindow} from "@background/tabs";
import * as browser from 'webextension-polyfill';
import {getSetting} from "@helpers/settings";
import {isPopoutUrl, monitorsToJudgeBy, openMode, pickPopout, popoutCreate, popoutSize, popoutTries, popoutUrl, POPUP_ASKED} from "@helpers/popout";
import {chooseRestoreDisplays} from "@helpers/geometry";
import {knownDisplays} from "@background/windows";
import * as S from "@strings";
import {IScreenBounds} from "@types";

export async function openSidebar() {
	await browser.sidebarAction.open();
}

// "Open popup" in the icon's menu: asked for by name, so this popup stays
// also while the pop-out window is open (POPUP_ASKED, read by popup.tsx; the
// icon's own popup makes way for the pop-out window). The icon gets its
// normal popup back afterwards, also when the browser refused to open one:
// left set, an icon in Own tab or Pop-out window mode would be stuck on the popup.
export async function openPopup() {
	await browser.action.setPopup({popup: "popup.html?popup=true" + POPUP_ASKED});
	try {
		await browser.action.openPopup();
	} finally {
		await setupPopup();
	}
}

// `asked`: "Open in own tab" in the icon's menu, asked for by name: the own
// tab opens also while the pop-out window is open. A click on the icon (Own
// tab mode) brings an open pop-out window to the front when there is no own tab.
export async function openAsOwnTab(asked = false) {
	const popup_page = browser.runtime.getURL("popup.html");
	const tabs = await browser.tabs.query({});

	let currentTab : browser.Tabs.OnActivatedActiveInfoType;
	let previousTab : browser.Tabs.OnActivatedActiveInfoType;

	await tabsActiveLoaded;
	if (!!globalTabsActive && globalTabsActive.length > 1) {
		currentTab = globalTabsActive[globalTabsActive.length - 1];
		previousTab = globalTabsActive[globalTabsActive.length - 2];
	}

	// an open Tab Manager tab, the one in the current window first. url can be
	// missing on tabs the extension may not see (incognito), hence the guard
	const current = await browser.windows.getLastFocused();
	const existing = tabs
		.filter((tab) => (tab.url || tab.pendingUrl || "").startsWith(popup_page))
		// the pop-out window is not an own tab (it is looked for below)
		.filter((tab) => !isPopoutUrl(tab.url || tab.pendingUrl, popup_page))
		.sort((a, b) => (a.windowId === current.id ? 0 : 1) - (b.windowId === current.id ? 0 : 1))[0];

	if (existing) {
		// clicking the icon while already on the Tab Manager tab toggles back
		if (currentTab && currentTab.tabId === existing.id && previousTab && previousTab.tabId) {
			await focusOnTabAndWindow(previousTab.tabId, previousTab.windowId);
		} else {
			await focusOnTabAndWindow(existing.id, existing.windowId);
		}
		return;
	}
	// no own tab, but the pop-out window is open somewhere: that one comes to
	// the front. The own tab goes first here on purpose: the icon is set to
	// Own tab, and its click switches between the own tab and the tab before
	// it; an open pop-out window must not take that away
	const popout = asked ? undefined : await findPopout();
	if (popout) {
		await showWindow(popout.windowId);
		return;
	}
	await browser.tabs.create({url: "popup.html"});
}

// what the toolbar icon opens (helpers/popout.ts openMode)
async function iconMode() {
	return openMode(await getSetting("openInOwnTab"), await getSetting("openInOwnWindow"));
}

// a click on the toolbar icon while it has no popup: the own tab or the pop-out window
async function iconClicked() {
	if (await iconMode() === "window") await togglePopout();
	else await openAsOwnTab(false);
}

// to the front, also from the taskbar
async function showWindow(windowId : number) {
	const win = await browser.windows.get(windowId).catch(() => undefined);
	if (win && win.state === "minimized") await browser.windows.update(windowId, {state: "normal"});
	await browser.windows.update(windowId, {focused: true});
}

// The pop-out window's tab. Only in a popup-type window: the same page in a
// browser window (opened from the history, or a saved window restored) is not
// the pop-out window, and must not stand in for it.
export async function findPopout() : Promise<browser.Tabs.Tab | undefined> {
	const popup_page = browser.runtime.getURL("popup.html");
	const candidates = (await browser.tabs.query({})).filter((tab) => isPopoutUrl(tab.url || tab.pendingUrl, popup_page));
	if (candidates.length === 0) return undefined;
	return pickPopout(candidates, (await browser.windows.getAll({windowTypes: ["popup"]})).map((w) => w.id), popup_page);
}

// "Pop-out window" as what the icon opens: a click opens the pop-out window or
// brings it to the front; a click while it has the focus goes back to the
// browser window you came from
async function togglePopout() {
	const existing = await findPopout();
	if (existing) {
		const win = await browser.windows.get(existing.windowId).catch(() => undefined);
		if (win && win.focused) {
			// the browser window that had the focus before it, by the record of
			// real focus (a window opened in the background is not it)
			const back = lastActiveBrowserWindow(await browser.windows.getAll({populate: true}),
				await getLocalStorageMap<number, number>(S.windowLastActive), browser.runtime.getURL("popup.html"));
			if (back && back.id !== undefined) {
				await showWindow(back.id);
				return;
			}
		}
		await showWindow(existing.windowId);
		return;
	}
	await openPopout();
}

// The header's pop-out button: Tab Manager Plus in a small window of its own
// (type popup: no tab strip, no address bar), as large as the popup is set to.
// One at a time: a second click brings the open one to the front.
// It opens where it was last time, at the size it had, while that place can
// still be seen on the monitors there are now (a monitor may be gone);
// otherwise the browser places it. `screen` and `sent`: the popup's monitor
// and display list, as for restoring a saved window (windows.ts
// windowGeometry); from the icon or its menu the worker has only its own.
// Two requests at once (a double click on the icon) share one run: each on
// its own would find no window yet and open one.
let opening : Promise<void> | null = null;
export function openPopout(screen? : IScreenBounds, sent? : IScreenBounds[]) : Promise<void> {
	if (!opening) opening = showOrCreatePopout(screen, sent).finally(() => { opening = null; });
	return opening;
}

// Is a pop-out window being opened right now? Its tab is blank at first
// (Firefox: about:blank); only then may a blank popup-type window be taken
// for it. A site's own sign-in or payment window is blank at first too.
export function popoutBeingOpened() : boolean {
	return opening !== null;
}

// resolves when no pop-out window is being opened (at once when none is)
export function popoutOpening() : Promise<void> {
	return opening ? opening.catch(() => {}) : Promise.resolve();
}

async function showOrCreatePopout(screen? : IScreenBounds, sent? : IScreenBounds[]) {
	const existing = await findPopout();
	if (existing) {
		await showWindow(existing.windowId);
		return;
	}
	const url = popoutUrl(browser.runtime.getURL("popup.html"));
	const saved = await getLocalStorage(S.popoutBounds, null);
	// judged only by a complete monitor list (helpers/popout.ts monitorsToJudgeBy)
	const own = await knownDisplays(screen);
	const displays = monitorsToJudgeBy(own.error ? false : own.permission, chooseRestoreDisplays(sent, own.displays).displays);
	const place = popoutCreate(saved, displays, await getSetting("tabWidth"), await getSetting("tabHeight"));
	// The browser may refuse what is asked for (Chrome: "Bounds must be at
	// least 50% within visible screen space"). Then the same size placed by
	// the browser, and last the popup's size: a remembered size larger than
	// the screens there are now is refused wherever it is put, and without
	// this step the window could never be opened again (its page, which
	// saves the place, never ran).
	const fresh = popoutSize(await getSetting("tabWidth"), await getSetting("tabHeight"));
	const tries = popoutTries(place, fresh);
	let created : browser.Windows.Window | undefined;
	for (let i = 0; i < tries.length; i++) {
		try {
			created = await browser.windows.create({url, type: "popup", focused: true, ...tries[i].create});
			// the remembered size was given up: forgotten, so that the page
			// fits this window to the popup size as it does a first one
			if (tries[i].dropped === "the saved size") await browser.storage.local.remove(S.popoutBounds);
			break;
		} catch (e) {
			if (i === tries.length - 1) throw e;
			console.error("pop-out window: refused, trying without " + tries[i + 1].dropped, e);
		}
	}
	// Firefox lists the new tab as about:blank until the page is there; a
	// second request in that gap would find no pop-out window and open
	// another. This run (which later requests share) ends when it is listed.
	for (let i = 0; i < 30 && created && !(await findPopout()); i++) await new Promise((r) => setTimeout(r, 100));
}

// must stay synchronous: it runs during the service worker's first event loop
// turn so that the click that woke the worker is not missed. onClicked only
// fires while no popup url is set, so registering unconditionally is safe -
// setupPopup() below decides which mode is active via setPopup.
export function setupPopupListeners() {
	browser.action.onClicked.removeListener(iconClicked);
	browser.action.onClicked.addListener(iconClicked);
}

export async function setupPopup() {

	// own tab or pop-out window: no popup, the click goes to iconClicked
	if (await iconMode() !== "popup") {
		await browser.action.setPopup({popup: ""});
	} else {
		await browser.action.setPopup({popup: "popup.html?popup=true"});
	}
	if (browser.sidebarAction) {
		await browser.sidebarAction.setPanel({panel: "popup.html?panel=true"});
	}
}