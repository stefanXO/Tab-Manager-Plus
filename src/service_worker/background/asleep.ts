"use strict";

// The worker's side of tabs that come back asleep (helpers/asleep.ts).

import * as browser from 'webextension-polyfill';
import {Sleeper, canStartAsleep} from "@helpers/asleep";

const sleeper = new Sleeper({
	get: (id) => browser.tabs.get(id),
	discard: (id) => browser.tabs.discard(id),
}, !IS_FIREFOX);

// must stay synchronous (registered at worker start, as the other listeners)
export function setupSleepListeners() {
	browser.tabs.onUpdated.addListener((tabId, change, tab) => { void sleeper.updated(tabId, tab); });
	browser.tabs.onActivated.addListener(({tabId}) => { void sleeper.visited(tabId); });
	browser.tabs.onRemoved.addListener((tabId) => sleeper.drop(tabId));
}

// how many tabs are open in all windows
export async function openTabCount() : Promise<number> {
	return (await browser.tabs.query({})).length;
}

// Puts these tabs to sleep, each as soon as it can be (`title`: the one it had
// before); not waited for.
export function sleepTabs(tabs : readonly { id? : number, title? : string }[]) : void {
	for (const t of tabs) if (typeof t.id === "number") void sleeper.add(t.id, t.title);
}

// this tab is about to be closed: it needs no sleep (which could change its id)
export function letBe(id : number) : void {
	sleeper.drop(id);
}

// tabs.create for a tab that comes back, `asleep` or not. Firefox makes it
// asleep (`title`: what it shows until it is used); where it refuses that, and
// in Chrome, it is made awake: sleepTabs then.
export async function createTab(data : browser.Tabs.CreateCreatePropertiesType, asleep : boolean, title? : string) : Promise<browser.Tabs.Tab> {
	if (IS_FIREFOX && asleep && !data.active && canStartAsleep(data.url)) {
		try {
			return await browser.tabs.create({ ...data, active: false, discarded: true, ...(title ? { title } : {}) });
		} catch (e) {
			console.error(e);
		}
	}
	return browser.tabs.create(data);
}
