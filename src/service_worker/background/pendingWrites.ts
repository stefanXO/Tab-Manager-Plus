"use strict";

// The background's side of the journals of what Tab Manager pages have not
// written yet (../../popup/pendingJournal.ts): a page keeps a port open while
// its journal holds something; when the port closes (the page closed, or
// moved on) the journal is applied to the saved windows here, where it does
// not depend on the page still running.

import * as browser from 'webextension-polyfill';
import { serialized } from "@helpers/storage";
import { settleJournals, ownerOfPort, isJournalKey, JOURNAL_PREFIX } from "../../popup/pendingJournal.ts";

// owners whose port is open, and the ones whose port closed while this
// background ran (kept: a write of theirs may still land, see onChanged)
const live = new Set<string>();
const gone = new Set<string>();

// Applies the journals of the owners `dead` says are gone, one at a time with
// the other read-change-writes of the background
function settle(dead : (owner : string) => boolean) : Promise<void> {
	return serialized(async function () {
		const all = await browser.storage.local.get(null) as Record<string, unknown>;
		const done = settleJournals(all, dead, Date.now());
		if (!done) return;
		if (Object.keys(done.set).length) await browser.storage.local.set(done.set);
		if (done.remove.length) await browser.storage.local.remove(done.remove);
	}).catch(function (e) {
		console.error(e);
	});
}

// registered in the first turn of the background (service_worker.ts)
export function setupPendingWrites() {
	browser.runtime.onConnect.addListener(function (port) {
		const owner = ownerOfPort(port.name);
		if (!owner) return;
		live.add(owner);
		gone.delete(owner);
		port.onDisconnect.addListener(function () {
			live.delete(owner);
			gone.add(owner);
			void settle((o) => gone.has(o) && !live.has(o));
		});
	});
	// a write the page started just before it closed may land after the port
	// closed: its journal is applied too
	browser.storage.onChanged.addListener(function (changes, area) {
		if (area !== "local") return;
		const late = Object.keys(changes).some((key) => isJournalKey(key) && gone.has(key.slice(JOURNAL_PREFIX.length)));
		if (late) void settle((o) => gone.has(o) && !live.has(o));
	});
}

// At browser start (or an update of the extension): journals left by pages of
// before, which closed with the browser or crashed. No page has a port open
// yet that could own them.
export function settleLeftJournals() : Promise<void> {
	return settle((o) => !live.has(o));
}
