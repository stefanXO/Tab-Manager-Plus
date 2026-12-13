"use strict";

import {getLocalStorage, setLocalStorage} from "@helpers/storage";
import {trackLastTab} from "@background/actions"
import {globalTabsActive, tabsActiveLoaded, persistTabsActive, forgetTab, sessionStarted} from '@context';
import {debounce} from "@helpers/utils";
import {checkWindow, createWindowWithTabs} from '@background/windows';
import {retryRestoreMatch} from '@background/tracking';
import {countedTabList} from "@helpers/ownWindow";
import {badgeLabel, badgeHover, badgeStats, badgeWrites, windowBadges} from "@helpers/badgeText";
import * as S from "@strings";
import * as browser from 'webextension-polyfill';
import {getSetting} from "@helpers/settings";
import {openTabsAt, ISavedTabOpen} from "@helpers/openTabs";
import {tabLimiter} from "@helpers/tabLimit";
import {holdWindow, releaseWindow, isHeld} from "@background/limitHold";
import {POPUP_PORT} from "@helpers/popupPort";

// must stay synchronous: it runs during the service worker's first event loop
// turn so that the events that woke the worker are not missed
export function setupTabListeners() {
	browser.runtime.onConnect.removeListener(popupConnected);
	browser.runtime.onConnect.addListener(popupConnected);
	browser.tabs.onCreated.removeListener(tabAdded);
	browser.tabs.onUpdated.removeListener(tabPageChanged);
	browser.tabs.onRemoved.removeListener(tabCountChanged);
	browser.tabs.onReplaced.removeListener(tabCountChanged);
	browser.tabs.onDetached.removeListener(tabCountChanged);
	browser.tabs.onAttached.removeListener(tabCountChanged);
	browser.tabs.onActivated.removeListener(tabActiveChanged);
	browser.tabs.onMoved.removeListener(tabCountChanged);
	browser.tabs.onRemoved.removeListener(tabRemoved);
	browser.windows.onCreated.removeListener(windowArrived);

	browser.tabs.onCreated.removeListener(checkTabCreate);
	browser.tabs.onUpdated.removeListener(checkTabUpdate);
	browser.tabs.onRemoved.removeListener(checkTabRemove);
	browser.tabs.onDetached.removeListener(checkTabDetached);
	browser.tabs.onAttached.removeListener(checkTabAttached);
	browser.tabs.onMoved.removeListener(checkTabMoved);

	browser.tabs.onCreated.addListener(tabAdded);
	browser.tabs.onUpdated.addListener(tabPageChanged);
	browser.tabs.onRemoved.addListener(tabCountChanged);
	browser.tabs.onReplaced.addListener(tabCountChanged);
	browser.tabs.onDetached.addListener(tabCountChanged);
	browser.tabs.onAttached.addListener(tabCountChanged);
	browser.tabs.onActivated.addListener(tabActiveChanged);
	browser.tabs.onMoved.addListener(tabCountChanged);
	browser.tabs.onRemoved.addListener(tabRemoved);
	// the tab limit leaves tabs alone that arrive together with their window
	browser.windows.onCreated.addListener(windowArrived);

	browser.tabs.onCreated.addListener(checkTabCreate); // 1, tab
	browser.tabs.onUpdated.addListener(checkTabUpdate); // 3, tabid, changeinfo, tab
	browser.tabs.onRemoved.addListener(checkTabRemove); // 2, tabid, removeinfo
	browser.tabs.onDetached.addListener(checkTabDetached); // 2, tabid, detachinfo
	browser.tabs.onAttached.addListener(checkTabAttached); // 2, tabid, attachinfo
	browser.tabs.onMoved.addListener(checkTabMoved); // 2, tabid, moveinfo
}

export async function discardTabs(tabs) {
	for (const tab of tabs) {
		if (!tab.discarded) {
			browser.tabs.discard(tab.id).catch(function (e) {
				console.error(e);
				console.log(e.message);
			});
		}
	}
}

export async function closeTabs(tabs) {
	for (const tab of tabs) {
		await browser.tabs.remove(tab.id);
	}
}

// the open tabs dragged onto an open window (not onto one of its tabs): moved
// to its end, one after the other. A tab the browser refuses (closed
// meanwhile, a private tab into a normal window) is logged and skipped, the
// rest still move. Resolves with how many moved, so the popup can say so.
export async function moveTabsToWindow(windowId, tabs) : Promise<number> {
	let moved = 0;
	for (const tab of tabs) {
		try {
			await browser.tabs.move(tab.id, {windowId: windowId, index: -1});
			moved++;
			await browser.tabs.update(tab.id, {pinned: tab.pinned});
		} catch (e) {
			console.error("could not move the tab", tab.id, e);
		}
	}
	return moved;
}

// saved tabs dragged from a saved window into an open window (the popup waits
// for this): opened in the background at the drop position, the saved window
// is not changed. Resolves with how many tabs opened. The tab limit leaves
// them where the user dropped them (limitHold.ts).
export async function openSavedTabs(windowId : number, index : number | undefined, tabs : ISavedTabOpen[] = []) : Promise<number> {
	holdWindow(windowId);
	try {
		const opened = await openTabsAt((data) => browser.tabs.create(data), windowId, index, tabs, IS_FIREFOX);
		return opened.length;
	} finally {
		releaseWindow(windowId);
	}
}

export function focusOnTabAndWindowDelayed(tabId: number, windowId: number) {
	setTimeout(() => focusOnTabAndWindow(tabId, windowId), 125);
}

export async function focusOnTabAndWindow(tabId : number, windowId : number) {
	await browser.windows.update(windowId, {focused: true});
	await browser.tabs.update(tabId, {active: true});
	await tabActiveChanged({tabId: tabId, windowId: windowId});
}

export async function updateTabCount() {
	let run = true;

	const badge = await getSetting("badge");
	if (!badge) run = false;

	if (run) {
		let result = await browser.tabs.query({});
		const page = browser.runtime.getURL("popup.html");
		// without Tab Manager Plus's own window while the list hides it (helpers/ownWindow.ts)
		const counted = !!result && !!result.length ? countedTabList(result, page, await getSetting("hideOwnWindow")) : [];
		const mode = await getSetting("badgeCount");
		const counts = badgeStats(counted);
		await setWindowBadges(mode === "window" ? counted : undefined, result || []);
		await browser.action.setBadgeText({text: badgeLabel(mode, counts)});
		hoverTitle = badgeHover(mode, counts, IS_FIREFOX);
		await writeHoverTitle();
		await browser.action.setBadgeBackgroundColor({color: "purple"});
		const _to_remove : number[] = [];

		await tabsActiveLoaded;
		if (!!globalTabsActive) {
			for (let i = 0; i < globalTabsActive.length; i++) {
				const t = globalTabsActive[i];
				let found = false;
				if (!!result && !!result.length) {
					for (let j = 0; j < result.length; j++) {
						if (result[j].id === t.tabId) found = true;
					}
				}
				if (!found) _to_remove.push(i);
			}
		}

		const pruned = _to_remove.length > 0;
		while (_to_remove.length > 0) {
			let index = _to_remove.pop();
			if (!!globalTabsActive && globalTabsActive.length > 0) {
				if (!!globalTabsActive[index]) globalTabsActive.splice(index, 1);
			}
		}
		if (pruned) persistTabsActive();

	} else {
		await setWindowBadges(undefined, await browser.tabs.query({}));
		await browser.action.setBadgeText({text: ""});
		hoverTitle = "";
		await writeHoverTitle();
	}
}

function tabCountChanged() {
	updateTabCountDebounce();
}

function tabPageChanged(tabId : number, change : browser.Tabs.OnUpdatedChangeInfoType) {
	if (!IS_FIREFOX && (change.status !== undefined || change.url !== undefined || change.discarded !== undefined)) windowBadgesSet.delete(tabId);
	updateTabCountDebounce();
}

// "The icon counts: Per window" (#258): each window's icon shows its own
// tab count, also with two windows side by side. Firefox takes a badge per
// window, Chrome only per tab (helpers/badgeText.ts windowBadges). `counted`
// undefined: no badges of their own, the ones set are taken back. What is set
// is remembered here, so an update only writes what changed; a flag in
// storage tells a restarted worker that some may still be set.
const windowBadgesSet = new Map<number, string>();
let windowBadgesStored : boolean | undefined;

// one update after the other: two at once would each write from the same memory
let windowBadgesQueue : Promise<void> = Promise.resolve();
function setWindowBadges(counted : browser.Tabs.Tab[] | undefined, all : browser.Tabs.Tab[]) : Promise<void> {
	windowBadgesQueue = windowBadgesQueue.then(() => writeWindowBadges(counted, all)).catch((e) => console.error("window badges", e));
	return windowBadgesQueue;
}

async function writeWindowBadges(counted : browser.Tabs.Tab[] | undefined, all : browser.Tabs.Tab[]) {
	const perTab = !IS_FIREFOX;
	if (counted === undefined) {
		if (windowBadgesStored === undefined) windowBadgesStored = !!(await getLocalStorage(S.badgePerWindow, false));
		if (!windowBadgesStored && windowBadgesSet.size === 0) return;
	} else if (windowBadgesStored !== true) {
		windowBadgesStored = true;
		await setLocalStorage(S.badgePerWindow, true);
	}
	const want = counted === undefined ? new Map<number, string>() : windowBadges(counted, perTab);
	const alive = new Set<number>(all.map((t) => (perTab ? t.id : t.windowId) as number));
	// after a restart nothing is remembered: take back every open one
	const have = counted === undefined && windowBadgesSet.size === 0 ? new Map([...alive].map((k) => [k, "?"] as [number, string])) : windowBadgesSet;
	for (const [key, text] of badgeWrites(want, have, alive)) {
		try {
			await browser.action.setBadgeText(perTab ? {tabId: key, text: text} : {windowId: key, text: text});
		} catch (e) {
			// the tab or window closed meanwhile
		}
		if (text === null) windowBadgesSet.delete(key);
		else windowBadgesSet.set(key, text);
	}
	for (const key of [...windowBadgesSet.keys()]) if (!alive.has(key)) windowBadgesSet.delete(key);
	if (counted === undefined) {
		windowBadgesSet.clear();
		windowBadgesStored = false;
		await setLocalStorage(S.badgePerWindow, false);
	}
}

export const updateTabCountDebounce = debounce(updateTabCount, 250);

// The icon's hover title as updateTabCount last made it, and the popups that
// show right now (helpers/popupPort.ts): while one shows the title is empty.
// An empty title brings back the default hover text (the extension's name)
// in Chrome and in Firefox; null does that only in Firefox, Chrome rejects it.
// A worker that starts while a popup shows has no port yet and writes the
// full title once; the popup connects again and it is emptied.
let hoverTitle = "";
const popupsOpen = new Set<browser.Runtime.Port>();

async function writeHoverTitle() {
	await browser.action.setTitle({title: popupsOpen.size > 0 ? "" : hoverTitle});
}

function popupConnected(port : browser.Runtime.Port) {
	if (port.name !== POPUP_PORT) return;
	popupsOpen.add(port);
	port.onDisconnect.addListener(() => {
		popupsOpen.delete(port);
		writeHoverTitle().catch((e) => console.error(e));
	});
	writeHoverTitle().catch((e) => console.error(e));
}

// "Limit Tabs Per Window" (helpers/tabLimit.ts has the rules)
const tabLimit = tabLimiter({
	now: () => Date.now(),
	limit: () => getSetting("tabLimit"),
	sessionStart: () => sessionStarted,
	tab: (tabId) => browser.tabs.get(tabId).catch(() => undefined),
	count: async (windowId) => (await browser.tabs.query({windowId: windowId})).length,
	moveOut: (tab) => createWindowWithTabs([tab as browser.Tabs.Tab], tab.incognito),
	held: isHeld,
	failed: (e) => console.error("tab limit", e)
});

function windowArrived(window : browser.Windows.Window) {
	if (window.id !== undefined) tabLimit.windowCreated(window.id);
}

function tabAdded(tab : browser.Tabs.Tab) {
	updateTabCountDebounce();
	if (tab.id === undefined || tab.id === browser.tabs.TAB_ID_NONE) return;
	// returned like the listeners below. It never rejects: a failed check is
	// logged by the limiter itself
	return tabLimit.tabCreated(tab);
}

function tabActiveChanged(tab : browser.Tabs.OnActivatedActiveInfoType) {
	updateTabCountDebounce();
	// returned so the event keeps the worker alive until the history is written
	return trackLastTab(tab);
}

function tabRemoved(tabId : number) {
	return forgetTab(tabId);
}

// checkWindow rehashes the whole window, so collapse bursts of tab events
// into one trailing call per window
const checkWindowTimers : Map<number, ReturnType<typeof setTimeout>> = new Map();

function checkWindowDebounced(windowId : number) {
	if (!windowId) return;
	const timer = checkWindowTimers.get(windowId);
	if (timer) clearTimeout(timer);
	checkWindowTimers.set(windowId, setTimeout(function () {
		checkWindowTimers.delete(windowId);
		checkWindow(windowId).catch(function (e) {
			console.error(e);
		});
		// a window session restore is still filling may only now match its entry
		retryRestoreMatch().catch(function (e) {
			console.error(e);
		});
	}, 500));
}

async function checkTabCreate(tab) {
	checkWindowDebounced(tab.windowId);
}

async function checkTabUpdate(tabid, changeinfo, tab) {
	checkWindowDebounced(tab.windowId);
}

async function checkTabRemove(tabid, removeinfo) {
	if (removeinfo.isWindowClosing) return;
	checkWindowDebounced(removeinfo.windowId);
}

async function checkTabDetached(tabid, detachinfo) {
	checkWindowDebounced(detachinfo.oldWindowId);
}

async function checkTabAttached(tabid, attachinfo) {
	checkWindowDebounced(attachinfo.newWindowId);
}

async function checkTabMoved(tabid, moveinfo) {
	checkWindowDebounced(moveinfo.windowId);
}