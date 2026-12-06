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
// the tokens of the deletes a page took back (Undo) and said so on its port:
// its journal in storage may still hold them when the page closes before the
// write that empties it lands
const withdrawn = new Set<string>();

// How long after the background starts (or a settle failed) the journals that
// no open port owns are applied: a page whose port closed with the background
// that stopped moves its journal to a new owner in the meantime
export const SWEEP_DELAY = 10000;

// Applies the journals of the owners `dead` says are gone, one at a time with
// the other read-change-writes of the background. A failed one is tried again
// later (sweep).
function settle(dead : (owner : string) => boolean) : Promise<void> {
	return serialized(async function () {
		const all = await browser.storage.local.get(null) as Record<string, unknown>;
		const done = settleJournals(all, dead, Date.now(), withdrawn);
		if (!done) return;
		if (Object.keys(done.set).length) await browser.storage.local.set(done.set);
		if (done.remove.length) await browser.storage.local.remove(done.remove);
	}).catch(function (e) {
		console.error(e);
		sweepLater();
	});
}

// the journals no open port owns, a moment from now: left by a page whose
// close this background never heard of (it was not running, or a settle
// failed)
let sweeping : ReturnType<typeof setTimeout> | undefined;
function sweepLater() {
	clearTimeout(sweeping);
	sweeping = setTimeout(function () {
		void settle((o) => !live.has(o));
	}, SWEEP_DELAY);
}

// registered in the first turn of the background (service_worker.ts)
export function setupPendingWrites() {
	browser.runtime.onConnect.addListener(function (port) {
		const owner = ownerOfPort(port.name);
		if (!owner) return;
		live.add(owner);
		gone.delete(owner);
		// an Undo: these deletes are not to be applied any more
		port.onMessage.addListener(function (message : unknown) {
			const tokens = (message as { withdraw? : unknown } | null)?.withdraw;
			if (Array.isArray(tokens)) for (const t of tokens) if (typeof t === "string") withdrawn.add(t);
		});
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
	sweepLater();
}

// At browser start (or an update of the extension): journals left by pages of
// before, which closed with the browser or crashed. No page has a port open
// yet that could own them.
export function settleLeftJournals() : Promise<void> {
	return settle((o) => !live.has(o));
}
