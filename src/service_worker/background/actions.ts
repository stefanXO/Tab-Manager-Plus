"use strict";

import { globalTabsActive, tabsActiveLoaded, persistTabsActive } from '@context'
import * as S from "@strings";
import { focusOnWindow, focusOnWindowDelayed, createWindowWithTabs, createWindowWithSessionTabs, restoreDiagnostic, moveGroupToNewWindow } from '@background/windows';
import { windowFingerprint, windowSketch } from "@helpers/windows";
import type { StoredPrint, WindowSketch } from "@helpers/windows";
import { workerVersion } from "@helpers/workerVersion";
import { getLocalStorageMap, setLocalStorageMap, setLocalStorageMaps, serialized } from "@helpers/storage";
import { setupPopup, openPopout, popoutBeingOpened } from "@ui/open";
import { updateTabCount, discardTabs, moveTabsToWindow, focusOnTabAndWindow, focusOnTabAndWindowDelayed, openSavedTabs } from "@background/tabs";
import { closeTabs, undoClosedTabs, shownClose } from "@background/closeUndo";
import { isPopoutUrl } from "@helpers/popout";
import { writeWindowTags } from "@background/windowValues";
import * as browser from 'webextension-polyfill';
import { ICommand } from '@types';

// Returning the handler's promise keeps the message channel open until the
// work is done, which also keeps the MV3 service worker alive for the whole
// operation (e.g. restoring a large session). Unknown commands return nothing
// so the channel is released immediately. A failed handler (say, focusing a
// tab that was closed meanwhile) is logged here; the popup's sendMessage
// resolves either way, none of its callers can do anything with the error.
export function handleMessages(message : unknown, sender : browser.Runtime.MessageSender) {
	if (!message || typeof message !== "object") return;
	let result : Promise<unknown> | void;
	try {
		result = dispatch(message as ICommand);
	} catch (e) {
		console.error(e);
		return;
	}
	if (!result) return;
	return result.catch(function (e) {
		console.error(e);
	});
}

function dispatch(request : ICommand) : Promise<unknown> | void {
	switch (request.command) {
		case S.reload_popup_controls:
			return setupPopup();
		case S.open_popout:
			// a refusal goes back to the popup, which shows it (the catch in
			// handleMessages would resolve with nothing)
			return openPopout(request.screen, request.displays).then(() => ({}), (e) => { console.error(e); return { error: e instanceof Error ? e.message : String(e) }; });
		case S.update_tab_count:
			return updateTabCount();
		case S.discard_tabs:
			return discardTabs(request.tabs);
		case S.move_tabs_to_window:
			return moveTabsToWindow(request.window_id, request.tabs);
		case S.focus_on_tab_and_window:
			if (!!request.tab) {
				return focusOnTabAndWindow(request.tab.id, request.tab.windowId);
			} else {
				return focusOnTabAndWindow(request.saved_tab.tabId, request.saved_tab.windowId);
			}
		case S.focus_on_tab_and_window_delayed:
			if (!!request.tab) {
				focusOnTabAndWindowDelayed(request.tab.id, request.tab.windowId);
			} else {
				focusOnTabAndWindowDelayed(request.saved_tab.tabId, request.saved_tab.windowId);
			}
			break;
		case S.focus_on_window:
			return focusOnWindow(request.window_id);
		case S.focus_on_window_delayed:
			focusOnWindowDelayed(request.window_id);
			break;
		case S.set_window_color:
			return setWindowColor(request.window_id, request.color);
		case S.set_window_name:
			return setWindowName(request.window_id, request.name);
		case S.create_window_with_tabs:
			return createWindowWithTabs(request.tabs, request.incognito);
		case S.create_window_with_session_tabs:
			return createWindowWithSessionTabs(request.session, request.tab_id, request.screen, request.displays);
		case S.restore_diagnostic:
			return restoreDiagnostic(request.screen, request.displays);
		// which worker code this is, for the popup's out-of-date check (popup/workerCheck.ts)
		case S.worker_version:
			return Promise.resolve(workerVersion());
		case S.close_tabs:
			return closeTabs(request.tab_ids, request.window_id, request.groups);
		case S.undo_close:
			return undoClosedTabs(request.close_id, request.by_address);
		case S.shown_close:
			return shownClose(request.close_id);
		case S.open_saved_tabs:
			return openSavedTabs(request.window_id, request.index, request.saved_tabs);
		// the new window's id, or what the browser said; the popup shows it
		case S.move_group_to_new_window:
			return moveGroupToNewWindow(request.group_id).then((windowId) => ({ windowId }), (e) => { console.error(e); return { error: e instanceof Error ? e.message : String(e) }; });
	}
}

export async function handleCommands(command : string) {
	if (command === S.switch_to_previous_active_tab) {
		await tabsActiveLoaded;
		// the last entry is the current tab; walk back past entries whose tab
		// is gone (closed while the history could not be pruned)
		while (globalTabsActive.length > 1) {
			const _tab = globalTabsActive[globalTabsActive.length - 2];
			// the pop-out window is no tab to go back to (recorded before it was left out below)
			if (await isPopoutTab(_tab)) {
				globalTabsActive.splice(globalTabsActive.length - 2, 1);
				await persistTabsActive();
				continue;
			}
			try {
				await focusOnTabAndWindow(_tab.tabId, _tab.windowId);
				return;
			} catch (e) {
				globalTabsActive.splice(globalTabsActive.length - 2, 1);
				await persistTabsActive();
			}
		}
	}
}

// Is this the pop-out window's tab? A popup-type window showing the pop-out
// page. Its page is not there yet when the tab is first active (Firefox:
// about:blank), so a blank popup-type window counts too, but only while a
// pop-out window is being opened: a site's own sign-in or payment window is
// a blank popup-type window at first as well, and that one belongs in the
// history like any tab.
async function isPopoutTab(tab : browser.Tabs.OnActivatedActiveInfoType) : Promise<boolean> {
	const win = await browser.windows.get(tab.windowId).catch(() => undefined);
	if (!win || win.type !== "popup") return false;
	const t = await browser.tabs.get(tab.tabId).catch(() => undefined);
	const url = (t && (t.url || t.pendingUrl)) || "";
	if (url === "" || url === "about:blank") return popoutBeingOpened();
	return isPopoutUrl(url, browser.runtime.getURL("popup.html"));
}

// The pop-out window's tab is left out of the history: it becomes active when
// its window opens, and "switch to the previous tab" (and the Own tab icon's
// way back) would lead to the pop-out window instead of the tab you were on.
// One activation at a time, in the order the events came: the check for the
// pop-out window asks the browser (one call for a browser window, two for a
// popup-type one), and without the queue a later activation could be
// recorded before an earlier one.
let trackQueue : Promise<void> = Promise.resolve();
export function trackLastTab(tab : browser.Tabs.OnActivatedActiveInfoType) : Promise<void> {
	trackQueue = trackQueue.then(() => recordLastTab(tab)).catch((e) => { console.error(e); });
	return trackQueue;
}

async function recordLastTab(tab : browser.Tabs.OnActivatedActiveInfoType) {
	if (!!tab && !!tab.tabId) {
		if (await isPopoutTab(tab)) return;
		await tabsActiveLoaded;
		if (!!globalTabsActive && globalTabsActive.length > 0) {
			var lastActive = globalTabsActive[globalTabsActive.length - 1];
			if (!!lastActive && lastActive.tabId === tab.tabId && lastActive.windowId === tab.windowId) {
				return;
			}
		}
		while (globalTabsActive.length > 20) {
			globalTabsActive.shift();
		}
		for (let i = globalTabsActive.length - 1; i >= 0; i--) {
			if (globalTabsActive[i].tabId === tab.tabId) {
				globalTabsActive.splice(i, 1);
			}
		}
		globalTabsActive.push(tab);
		await persistTabsActive();
	}
}

export async function setWindowColor(windowId : number, color : string) {
	await serialized(async function () {
		var colors : Map<number, string> = await getLocalStorageMap<number, string>(S.windowColors);
		if (!!color) {
			colors.set(windowId, color);
		} else {
			colors.delete(windowId);
		}
		await setLocalStorageMap(S.windowColors, colors);
		await updateWindowHash(windowId);
		await writeWindowTags([windowId], await getLocalStorageMap<number, string>(S.windowNames), colors);
	});
	notifyRefresh([windowId]);
}

export async function setWindowName(windowId: number, name : string) {
	await serialized(async function () {
		var names : Map<number, string> = await getLocalStorageMap<number, string>(S.windowNames);
		if (!!name) {
			names.set(windowId, name);
		} else {
			names.delete(windowId);
		}
		await setLocalStorageMap(S.windowNames, names);
		await updateWindowHash(windowId);
		await writeWindowTags([windowId], names, await getLocalStorageMap<number, string>(S.windowColors));
	});
	notifyRefresh([windowId]);
}

// tells the popup to re-read the names and colors of these windows; nobody
// listens while the popup is closed, which is the common case
export function notifyRefresh(windowIds : number[]) {
	browser.runtime.sendMessage<ICommand>({
		command: S.refresh_windows,
		window_ids: windowIds
	}).catch(function () {});
}

// what the window is recognized by after a restart: its fingerprint and its
// sketch, kept only while it has a name or color (a window that lost both
// keeps a stale pair until the hourly cleanup, as before)
async function updateWindowHash(windowId : number) {
	const window = await browser.windows.get(windowId, {populate: true});
	const hash = await windowFingerprint(window);
	const hashes : Map<number, StoredPrint> = await getLocalStorageMap<number, StoredPrint>(S.windowHashes);
	const sketches : Map<number, WindowSketch> = await getLocalStorageMap<number, WindowSketch>(S.windowSketches);
	hashes.set(windowId, hash);
	sketches.set(windowId, windowSketch(window));
	await setLocalStorageMaps([[S.windowHashes, hashes], [S.windowSketches, sketches]]);
}