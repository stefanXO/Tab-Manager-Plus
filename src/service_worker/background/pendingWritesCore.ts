"use strict";

// The background's side of the journals of what Tab Manager pages have not
// written yet (../../popup/pendingJournal.ts). It alone decides what happens
// to the entries of a page that is gone: applies them to the saved windows,
// or drops the ones the page took back (Undo), and records each outcome in
// the ledger (OUTCOMES_KEY), which only it writes.
//
// A page keeps a port open while its journal holds something (one owner per
// page, a new port number, epoch, for each port it opens). A journal is the
// background's to apply when no port of its owner is open and a port of that
// owner with the journal's epoch or a later one closed while this background
// ran (the page closed; settled CLOSE_GRACE later, so a page whose port the
// browser dropped opens its next one first), or, a moment after the background starts, when no
// open page answers for its owner (ping): the page closed while the
// background was not running, or a settle failed.
//
// No browser APIs here (PendingWritesApi), so tests/pendingWrites.test.ts
// runs it against a fake browser; ./pendingWrites.ts wires it up.
//
// storage.local has no transactions. Every write here re-reads first what it
// depends on (the saved windows, the ledger and every journal, so a delete
// another page started meanwhile is kept back) and starts over when that
// changed, or when a port of an owner it applies opened meanwhile (the page
// lives: its journal is not the background's any more); what remains is the time
// between that re-read and the write (one storage call): a page's write of
// the saved windows landing just then is overwritten, as between two pages.
// Concretely: page A closes while live page B's own write (its countdown ran
// out) lands between the re-read and the write here; B's deleted saved window
// comes back, with no error. Two pages and one storage call of timing.
// A journal is removed only when it is still what was applied; a page's write
// landing between that check and the remove is lost (its tokens' outcomes
// are recorded already, so nothing it held is applied twice). A late write
// that lands after the settle (a page's write from a copy without a name it
// typed) is settled again on its storage change: names and whole saved
// windows the ledger has as applied are applied again (pendingJournal.ts).
//
// Not handled here, as on master: two pages that each delete the same single
// saved tab of a window holding two tabs with that address take both (the
// address fallback of withoutItems).

import { settleJournals, portOf, isJournalKey, readJournal, readOutcomes, recordOutcomes, JOURNAL_PREFIX, OUTCOMES_KEY, REPAIR_MS } from "../../popup/pendingJournal.ts";
import type { Journal } from "../../popup/pendingJournal.ts";

// How long after the background starts (or a settle failed) the journals that
// no open port owns are looked at: a page whose port closed with the
// background that stopped opens a new one in the meantime
export const SWEEP_DELAY = 10000;
// How long after a port closed its journal is settled: a port the browser
// dropped while the page lives is followed by the page's next one at once
// (its port of that owner opens first, and the settle leaves it alone)
export const CLOSE_GRACE = 1000;
// how often a settle starts over because what it read changed under it
export const SETTLE_ROUNDS = 5;

export interface PortLike {
	readonly name : string;
	onMessage : { addListener(fn : (message : unknown) => void) : void };
	onDisconnect : { addListener(fn : () => void) : void };
}

export interface PendingWritesApi {
	get(keys : string[] | null) : Promise<Record<string, unknown>>;
	set(values : Record<string, unknown>) : Promise<unknown>;
	remove(keys : string[]) : Promise<unknown>;
	// whether an open page says the journal of `owner` is its own (false when
	// none answers in time)
	ping(owner : string) : Promise<boolean>;
	now() : number;
	setTimeout(fn : () => void, ms : number) : unknown;
	clearTimeout(handle : unknown) : void;
	// one at a time with the background's other read-change-writes
	serialized<T>(fn : () => Promise<T>) : Promise<T>;
	error(e : unknown) : void;
}

const same = (a : unknown, b : unknown) => JSON.stringify(a) === JSON.stringify(b);

// what a settle builds on: the saved windows, the ledger, the journals
function basis(all : Record<string, unknown>) : unknown[] {
	return ["sessions", OUTCOMES_KEY, ...Object.keys(all).filter(isJournalKey).sort()].map((k) => [k, all[k]]);
}

export class PendingWritesBackground {
	// owners with a port open (how many: an old one may close after a new one opened)
	private readonly live = new Map<string, number>();
	// ports opened per owner, counted (a settle starts over when one opened
	// for an owner it is about to apply)
	private readonly opened = new Map<string, number>();
	// owners whose port closed while this background ran: the highest epoch closed
	private readonly closed = new Map<string, number>();
	// tokens an Undo took back, heard of on a port and not in the ledger yet
	private readonly withdrawn = new Set<string>();
	private sweeping : unknown;
	private readonly api : PendingWritesApi;

	constructor(api : PendingWritesApi) {
		this.api = api;
	}

	// a port opened (runtime.onConnect)
	connect(port : PortLike) : void {
		const p = portOf(port.name);
		if (!p) return;
		const { owner, epoch } = p;
		this.live.set(owner, (this.live.get(owner) || 0) + 1);
		this.opened.set(owner, (this.opened.get(owner) || 0) + 1);
		port.onMessage.addListener((message) => this.message(message));
		port.onDisconnect.addListener(() => {
			const n = (this.live.get(owner) || 1) - 1;
			if (n > 0) this.live.set(owner, n);
			else this.live.delete(owner);
			this.closed.set(owner, Math.max(this.closed.get(owner) ?? -1, epoch));
			this.api.setTimeout(() => { void this.settle(this.closedDead); }, CLOSE_GRACE);
		});
	}

	// storage.onChanged: a write the page started just before it closed may
	// land after its port closed; its journal is applied too
	changed(keys : readonly string[], area : string) : void {
		if (area !== "local") return;
		const late = keys.some((key) => isJournalKey(key) && this.closed.has(key.slice(JOURNAL_PREFIX.length)) && !this.live.has(key.slice(JOURNAL_PREFIX.length)));
		// (from its copy: what the background applied a moment ago may be gone)
		// (also CLOSE_GRACE later: the write may be a live page's whose port
		// the browser just dropped; its next port comes first)
		if (late) this.api.setTimeout(() => { void this.settle(this.closedDead, this.api.now() - REPAIR_MS); }, CLOSE_GRACE);
	}

	// the journals no open page owns, a moment from now
	sweepLater() : void {
		this.api.clearTimeout(this.sweeping);
		this.sweeping = this.api.setTimeout(() => { void this.sweep(); }, SWEEP_DELAY);
	}

	// Applies the journals no open page owns: left by pages that closed while
	// the background was not running (browser start, an update, a stop), or
	// whose settle failed. A page that answers keeps its journal (its port
	// could not reach the background, it opens a new one).
	async sweep() : Promise<void> {
		let owners : string[];
		try {
			const all = await this.api.get(null);
			owners = Object.keys(all).filter(isJournalKey).map((key) => key.slice(JOURNAL_PREFIX.length)).filter((o) => !this.live.has(o));
		} catch (e) {
			this.api.error(e);
			this.sweepLater();
			return;
		}
		if (owners.length === 0) return;
		const answers = await Promise.all(owners.map((o) => this.api.ping(o).catch(() => false)));
		const orphans = new Set(owners.filter((o, i) => !answers[i]));
		if (orphans.size === 0) return;
		await this.settle((o) => orphans.has(o) && !this.live.has(o));
	}

	// a message on a page's port: an Undo of the deletes with these tokens
	private message(message : unknown) : void {
		const tokens = (message as { withdraw? : unknown } | null)?.withdraw;
		if (!Array.isArray(tokens)) return;
		let any = false;
		for (const t of tokens) if (typeof t === "string") { this.withdrawn.add(t); any = true; }
		if (any) void this.recordWithdrawn();
	}

	// The Undos heard of, into the ledger: they hold when this background
	// stops before the page's own write of them lands (or that write is lost)
	private recordWithdrawn() : Promise<void> {
		return this.api.serialized(async () => {
			const heard = [...this.withdrawn];
			if (heard.length === 0) return;
			const got = await this.api.get([OUTCOMES_KEY]);
			const next = recordOutcomes(readOutcomes(got[OUTCOMES_KEY]), heard, "withdrawn", this.api.now());
			if (next) await this.api.set({ [OUTCOMES_KEY]: next });
			for (const t of heard) this.withdrawn.delete(t);
		}).catch((e) => {
			this.api.error(e);
			this.sweepLater();
		});
	}

	private readonly closedDead = (owner : string, j : Journal) : boolean => {
		if (this.live.has(owner)) return false;
		const closed = this.closed.get(owner);
		return closed !== undefined && (j.epoch ?? 0) <= closed;
	};

	// Applies the journals `dead` names, one at a time with the other
	// read-change-writes of the background; a failed one is tried again later
	// (sweep).
	settle(dead : (owner : string, journal : Journal) => boolean, repairSince? : number) : Promise<void> {
		return this.api.serialized(async () => {
			for (let round = 0; round < SETTLE_ROUNDS; round++) {
				const opened = new Map(this.opened);
				const all = await this.api.get(null);
				const heard = [...this.withdrawn];
				const plan = settleJournals(all, dead, this.api.now(), new Set(heard), repairSince);
				if (!plan) return;
				const owners = plan.remove.map((k) => k.slice(JOURNAL_PREFIX.length));
				// a port of an owner this applies opened meanwhile (its page lives)
				const reopened = () => owners.some((o) => (this.opened.get(o) || 0) !== (opened.get(o) || 0));
				if (Object.keys(plan.set).length) {
					// what this builds on, read again: the saved windows, the
					// ledger and every journal (one that started meanwhile has
					// tabs to keep back); changed meanwhile, start over
					const again = await this.api.get(null);
					if (!same(basis(again), basis(all)) || reopened()) continue;
					await this.api.set(plan.set);
					if (OUTCOMES_KEY in plan.set) for (const t of heard) this.withdrawn.delete(t);
				}
				// the journals, unless a late write of the page changed one
				const now = await this.api.get(plan.remove);
				// (not the journal of an owner whose port opened meanwhile: its page lives)
				const done = plan.remove.filter((k) => same(now[k], all[k]) && (this.opened.get(k.slice(JOURNAL_PREFIX.length)) || 0) === (opened.get(k.slice(JOURNAL_PREFIX.length)) || 0));
				if (done.length) await this.api.remove(done);
				if (done.length === plan.remove.length) return;
			}
			throw new Error("pending writes: storage kept changing under the settle");
		}).catch((e) => {
			this.api.error(e);
			this.sweepLater();
		});
	}
}

// the journal of `owner` in `all`, tidied (tests)
export function journalOf(all : Record<string, unknown>, owner : string) : Journal {
	return readJournal(all[JOURNAL_PREFIX + owner]);
}
