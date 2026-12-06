"use strict";

// Wires the background's side of the pages' journals (./pendingWritesCore.ts)
// to the browser.

import * as browser from 'webextension-polyfill';
import { serialized } from "@helpers/storage";
import { PendingWritesBackground } from "./pendingWritesCore.ts";
import { PING_KEY } from "../../popup/pendingJournal.ts";

// how long an open page has to say a journal is its own
const PING_WAIT = 1000;

const background = new PendingWritesBackground({
	get: (keys) => browser.storage.local.get(keys) as Promise<Record<string, unknown>>,
	set: (values) => browser.storage.local.set(values),
	remove: (keys) => browser.storage.local.remove(keys),
	// Only the page with that owner answers (the others stay silent, so the
	// first answer is the one that counts); none: the call fails
	ping: (owner) => new Promise<boolean>((resolve) => {
		const timer = setTimeout(() => resolve(false), PING_WAIT);
		browser.runtime.sendMessage({ [PING_KEY]: owner }).then(
			(answer) => { clearTimeout(timer); resolve(answer === true); },
			() => { clearTimeout(timer); resolve(false); }
		);
	}),
	now: () => Date.now(),
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
	serialized,
	error: (e) => console.error(e)
});

// registered in the first turn of the background (service_worker.ts)
export function setupPendingWrites() {
	browser.runtime.onConnect.addListener((port) => background.connect(port));
	browser.storage.onChanged.addListener((changes, area) => background.changed(Object.keys(changes), area));
	background.sweepLater();
}

// At browser start (or an update of the extension): journals left by pages of
// before, which closed with the browser or crashed
export function settleLeftJournals() : Promise<void> {
	return background.sweep();
}
