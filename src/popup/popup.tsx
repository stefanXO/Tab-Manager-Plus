"use strict";

import {migrated} from '@helpers/migrate';
import {readBootCache} from "@helpers/settings";
import {sizePopup} from "@helpers/popup_size";
import {isPopoutSearch, isPopoutUrl, pickPopout, popupAsked} from "@helpers/popout";
import {watchPopoutBounds} from "./popoutBounds";
import {POPUP_PORT, holdPopupPort} from "@helpers/popupPort";
import {applyTheme, readTheme} from "@helpers/theme";
import {trackWidthClasses} from "@helpers/widthClasses";
import {fetchBootData, startLive} from "./boot";
import * as browser from 'webextension-polyfill';
import {TabManager} from '@views';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import {perfCommit, perfOverlayWanted, startPerfOverlay} from "./perfOverlay";

declare global {
	interface Window {
		inPopup: boolean;
		inPanel: boolean;
		inPopout: boolean;
		optionPage: boolean;
		extensionVersion: string;
	}
}

window.inPopup = window.location.search.indexOf("?popup") > -1;
window.inPanel = window.location.search.indexOf("?panel") > -1;
// the pop-out window (the header's pop-out button): fills its window like the own tab
window.inPopout = isPopoutSearch(window.location.search);
// css/layout/frame.css: no minimum height in a window of its own
if (window.inPopout) document.documentElement.classList.add("popout-window");
window.extensionVersion = process.env.VERSION;
// the icon's hover card stays one line while the popup shows (helpers/popupPort.ts);
// Firefox closes its tooltip on the click by itself
if (window.inPopup && !IS_FIREFOX) holdPopupPort(() => browser.runtime.connect({name: POPUP_PORT}));
// the narrow layouts' classes (helpers/widthClasses.ts); early.js set them
// already in popup.html, the options page has no early.js
trackWidthClasses();


async function switchToOwnTab() : Promise<boolean> {
	// asked for by name ("Open popup" in the icon's menu): this popup stays,
	// whatever else is open
	if (popupAsked(window.location.search)) return false;
	const page = browser.runtime.getURL("popup.html");
	const tabs = await browser.tabs.query({});
	const current = await browser.windows.getLastFocused();
	// the pop-out window is open somewhere: it comes to the front instead of
	// this popup, also from the taskbar, and before an own tab (the icon is
	// set to Popup here; with Own tab the worker asks the own tab first,
	// service_worker/ui/open.ts openAsOwnTab)
	// (only a popup-type window is the pop-out window)
	// The same page may also sit in a browser window (history, a restored
	// saved window): the candidates are narrowed to popup-type windows before
	// one is picked, as the worker's findPopout does.
	const candidates = tabs.filter((tab) => isPopoutUrl(tab.url || tab.pendingUrl, page));
	const popups = candidates.length ? await browser.windows.getAll({windowTypes: ["popup"]}) : [];
	const popout = pickPopout(candidates, popups.map((w) => w.id), page);
	const win = popout && popups.find((w) => w.id === popout.windowId);
	if (win && win.id !== undefined) {
		// gone between the calls: the update fails, the popup shows
		try {
			if (win.state === "minimized") await browser.windows.update(win.id, {state: "normal"});
			await browser.windows.update(win.id, {focused: true});
			return true;
		} catch (e) {
			console.error("pop-out window: gone", e);
		}
	}
	const own = tabs
		.filter((tab) => (tab.url || tab.pendingUrl || "") === page)
		.sort((a, b) => (a.windowId === current.id ? 0 : 1) - (b.windowId === current.id ? 0 : 1))[0];
	if (!own) return false;
	await browser.windows.update(own.windowId, {focused: true});
	await browser.tabs.update(own.id, {active: true});
	return true;
}

// own tab and sidebar fill the page
function sizePage() {
	if (window.inPanel) {
		document.documentElement.style.maxHeight = "auto";
		document.documentElement.style.maxWidth = "auto";
		document.body.style.maxHeight = "auto";
		document.body.style.maxWidth = "auto";
	}
	document.documentElement.style.maxHeight = "100%";
	document.documentElement.style.maxWidth = "100%";
	document.documentElement.style.height = "100%";
	document.documentElement.style.width = "100%";
	document.body.style.maxHeight = "100%";
	document.body.style.maxWidth = "100%";
	document.body.style.height = "100%";
	document.body.style.width = "100%";
}

// the storage values the popup follows, listening from before the boot read (./boot.ts)
const live = startLive();

// set while a boot runs or once it succeeded; a failed boot clears it and retries
let booting = false;
let attempts = 0;

async function loadApp() {
	if (booting) return;
	try {
		booting = true;

		// 1. synchronous: size and theme from the cache of the last run, so the
		//    very first frame has the right popup size and colours
		const cache = readBootCache();
		applyTheme(readTheme(cache.theme, cache.dark));
		if (window.inPopup) sizePopup(cache.tabWidth || 0, cache.tabHeight || 0);
		else sizePage();

		// 2. everything the first render needs, in parallel: the own-tab check
		//    (a Tab Manager tab already open means the popup closes instead),
		//    settings, windows, their order, last-active times, names and
		//    colors, and the saved windows
		const [own, boot] = await Promise.all([
			window.inPopup ? switchToOwnTab() : Promise.resolve(false),
			migrated.then(() => fetchBootData(window.extensionVersion, live))
		]);
		if (own) {
			window.close();
			return;
		}
		applyTheme(boot.settings.theme);
		if (window.inPopup) sizePopup(boot.settings.tabWidth, boot.settings.tabHeight);

		if (window.inPopout) watchPopoutBounds(boot.settings.tabWidth, boot.settings.tabHeight).catch((e) => console.error("pop-out window: place", e));

		const container = document.getElementById('TMP');
		const root = createRoot(container!);
		const app = <TabManager optionsActive={!!window.optionPage} boot={boot}/>;
		// development builds only (src/popup/perfOverlay.ts); the production
		// build turns the condition into false and drops the overlay
		if (process.env.NODE_ENV !== "production" && perfOverlayWanted()) {
			startPerfOverlay();
			root.render(<React.Profiler id="TabManager" onRender={perfCommit}>{app}</React.Profiler>);
		} else {
			root.render(app);
		}
	} catch (err) {
		console.error(err);
		booting = false;
		// a storage or API call rejected at boot: try again a few times, then
		// give up. A slow machine does not land here, its awaits just take
		// longer and resolve.
		if (attempts++ < 10) setTimeout(loadApp, 250 * attempts);
	}
}

window.addEventListener("contextmenu", function (e) {
	e.preventDefault();
});

loadApp();
