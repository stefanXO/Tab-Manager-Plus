"use strict";

// A Tab Manager page's side of its journal (./pendingJournal.ts): what the
// page has not written to the saved windows yet, kept in storage under an
// owner of its own while there is any, with a port to the background open.
// When the page closes before writing it, the background applies it.
//
// The page writes only its own journal, never another's, and decides nothing
// about it once it is gone. Every write of the saved windows from the page
// takes the journal along (values(): one storage.local.set). An Undo is sent
// on the port as well (withdraw): the background records it in the ledger,
// so it holds when the page's own write of it is lost (a page that closes
// right after) or the background stops before that write lands. Sent again
// on every new port until the ledger has it.
//
// The page keeps one owner for its whole life; each port it opens gets the
// next number (epoch), and the journal carries the number of the port open
// when it was written: the background applies a journal only once a port of
// that number or a later one closed, so a port that closes while the page
// lives on (the background stopped) never lets it apply what the page still
// counts down.
//
// No browser APIs here (JournalKeeperApi): TabManager wires it up and
// tests/pendingWrites.test.ts runs it against a fake browser
// (tests/fakeBrowser.ts).

import { journalKey, portName, isEmptyJournal, EMPTY_JOURNAL, PING_KEY } from "./pendingJournal.ts";
import type { JournalDelete, JournalEdit, Outcomes } from "./pendingJournal.ts";

export interface KeeperPort {
	postMessage(message : unknown) : void;
	disconnect() : void;
	onDisconnect : { addListener(fn : () => void) : void };
}

export interface JournalKeeperApi {
	set(values : Record<string, unknown>) : Promise<unknown>;
	// the ledger as stored now
	outcomes() : Promise<Outcomes>;
	// throws when the background cannot be reached at all
	connect(name : string) : KeeperPort;
	now() : number;
	setTimeout(fn : () => void, ms : number) : unknown;
	error(e : unknown) : void;
}

export interface JournalKeeperOptions {
	api : JournalKeeperApi;
	// what is not written yet (tokens from tokenOf / newToken)
	current() : { deletes : JournalDelete[], edits : JournalEdit[] };
	// The background applied these tokens of the page's (it took the page for
	// gone: a frozen page, or one that did not answer in time). Storage has
	// them already: the page lets them go without writing them.
	applied?(tokens : string[]) : void;
	// an Undo of these came after the background had applied them
	undoTooLate?(tokens : string[]) : void;
}

const EMPTY_JSON = JSON.stringify(EMPTY_JOURNAL);
// refused journal writes tried again (a moment apart)
const RETRIES = 3;
const MAX_RECONNECT = 30000;

export function newToken() : string {
	return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
}

export class JournalKeeper {
	readonly owner = newToken();
	private readonly options : JournalKeeperOptions;
	private readonly api : JournalKeeperApi;
	private epoch = 0;
	private port : KeeperPort | null = null;
	// the journal as last written, with its epoch when it holds something
	// ("" when unsure: a write failed)
	private json = EMPTY_JSON;
	// storage writes started here and not settled yet: the port stays open
	// until all of them are done, so the background never reads a journal
	// that a write on its way is about to empty
	private writesOut = 0;
	private retries = 0;
	// wait before the next port when the last one closed right away (the
	// background cannot be reached): 0, then 1 s doubling up to 30 s
	private reconnectDelay = 0;
	private waiting = false;
	// Undos sent (or to send) that the ledger does not have yet
	private readonly withdrawals = new Set<string>();
	// tokens the ledger says the background applied
	private readonly settled = new Set<string>();
	private readonly tokens = new WeakMap<object, string>();
	private gone = false;

	constructor(options : JournalKeeperOptions) {
		this.options = options;
		this.api = options.api;
	}

	// a token for `item` (the same every time)
	tokenOf(item : object) : string {
		let token = this.tokens.get(item);
		if (!token) {
			token = newToken();
			this.tokens.set(item, token);
		}
		return token;
	}

	// Reads the ledger now (outcomes()): before the page writes deletes whose
	// countdown ran out, in case the background applied them meanwhile (a
	// frozen page wakes up; its countdown may run before the storage event)
	async refresh() : Promise<void> {
		try {
			this.outcomes(await this.api.outcomes());
		} catch (e) {
			this.api.error(e);
		}
	}

	// The journal entry a write takes along: none when storage has the
	// journal as it is now. A journal with something in it needs the port.
	values() : Record<string, unknown> {
		const journal = this.options.current();
		if (!isEmptyJournal(journal) && !this.port && !this.gone) this.open();
		// a new port (the last one closed under the page) stamps it anew: the
		// background applies it only once a port of that number closed
		const json = isEmptyJournal(journal) ? EMPTY_JSON : JSON.stringify({ ...journal, epoch: this.epoch });
		if (json === this.json) return {};
		this.json = json;
		return { [journalKey(this.owner)]: { ...journal, epoch: this.epoch, at: this.api.now() } };
	}

	// writes `values` (from values(), maybe with the saved windows) to
	// storage; the port goes once nothing waits any more
	write(values : Record<string, unknown>) : Promise<unknown> {
		this.writesOut++;
		let written : Promise<unknown>;
		try {
			written = Promise.resolve(this.api.set(values));
		} catch (err) {
			written = Promise.reject(err);
		}
		return written.then(() => {
			this.writesOut--;
			this.retries = 0;
			this.closeIdle();
		}, (err) => {
			this.writesOut--;
			// what the journal holds in storage is not known now: written
			// again a moment later (an Undo must reach storage even when
			// nothing else changes), and with the next change
			if (journalKey(this.owner) in values) this.json = "";
			if (!this.gone && this.retries < RETRIES) {
				this.retries++;
				this.api.setTimeout(() => this.save(), 1000);
			}
			throw err;
		});
	}

	// writes the journal when it changed (a delete, an Undo, a name typed)
	save() : void {
		if (this.gone) return;
		const values = this.values();
		if (Object.keys(values).length) this.write(values).catch((e) => this.api.error(e));
	}

	// An Undo took back the deletes with these tokens: the background hears
	// of it now, the journal loses them (save, through the caller's change).
	// With no port open (the background stopped, or the page waits before the
	// next port) one opens now: the journal may be empty after this Undo, so
	// nothing else would open one, and the page may close before its write
	// lands. open() sends the Undos the ledger does not have.
	withdraw(tokens : readonly string[]) : void {
		if (tokens.length === 0) return;
		for (const t of tokens) this.withdrawals.add(t);
		if (this.port) this.post(tokens);
		else if (!this.gone) this.open();
	}

	// The ledger changed (or was read): Undos it has are not sent any more;
	// tokens of this page it applied are let go (the page was taken for gone)
	outcomes(ledger : Outcomes) : void {
		const late : string[] = [];
		for (const t of [...this.withdrawals]) {
			if (!(t in ledger)) continue;
			this.withdrawals.delete(t);
			if (ledger[t].o === "applied") late.push(t);
		}
		// a port kept open for an Undo alone can go now
		this.closeIdle();
		const { deletes, edits } = this.options.current();
		const mine = [...deletes, ...edits].map((e) => e.token).filter((t) : t is string => t !== undefined && ledger[t]?.o === "applied" && !this.settled.has(t));
		for (const t of mine) this.settled.add(t);
		for (const t of late) this.settled.add(t);
		if (late.length) this.options.undoTooLate?.(late);
		if (mine.length) this.options.applied?.(mine);
	}

	// The background asks whether `owner`'s journal is this page's: it is,
	// and the port opens again now (the background is there)
	ping(owner : string) : boolean {
		if (this.gone || owner !== this.owner) return false;
		this.reconnectDelay = 0;
		if (!this.port) this.save();
		if (!this.port && !isEmptyJournal(this.options.current())) this.open();
		return true;
	}

	// the page is going: no more ports or retries (the open one closes with it)
	dispose() : void {
		this.gone = true;
	}

	// a ping message as the page gets it (runtime.onMessage): the answer, or
	// undefined for a message that is not one (another listener's)
	answer(message : unknown) : Promise<boolean> | undefined {
		const owner = (message as Record<string, unknown> | null)?.[PING_KEY];
		if (typeof owner !== "string") return undefined;
		return this.ping(owner) ? Promise.resolve(true) : undefined;
	}

	private post(tokens : readonly string[]) {
		if (!this.port) return;
		try {
			this.port.postMessage({ withdraw: [...tokens] });
		} catch (e) {
			this.api.error(e);
		}
	}

	private open() {
		this.epoch++;
		let port : KeeperPort;
		try {
			port = this.api.connect(portName(this.owner, this.epoch));
		} catch (e) {
			this.api.error(e);
			return;
		}
		const opened = this.api.now();
		this.port = port;
		// Undos the ledger does not have yet: this background may not have
		// heard of them (the last one stopped)
		if (this.withdrawals.size) this.post([...this.withdrawals]);
		// a port after one that closed under the page: the background may have
		// applied some of the page's tokens meanwhile
		if (this.epoch > 1) this.api.outcomes().then((ledger) => this.outcomes(ledger), (e) => this.api.error(e));
		// The background went away (a service worker that was stopped): a new
		// port if anything is still waiting. A port that closed at once is
		// not opened again at once (no loop of ports and writes while the
		// background cannot be reached).
		port.onDisconnect.addListener(() => {
			if (this.port !== port) return;
			this.port = null;
			if (this.gone) return;
			this.reconnectDelay = this.api.now() - opened < 1000 ? Math.min(Math.max(1000, this.reconnectDelay * 2), MAX_RECONNECT) : 0;
			if (this.reconnectDelay === 0) return this.reopen();
			if (this.waiting) return;
			this.waiting = true;
			this.api.setTimeout(() => {
				this.waiting = false;
				if (!this.gone && !this.port) this.reopen();
			}, this.reconnectDelay);
		});
	}

	// a new port when the journal still holds something, or an Undo the
	// ledger does not have yet (the background may not have heard of it)
	private reopen() {
		if (!isEmptyJournal(this.options.current()) || this.json !== EMPTY_JSON || this.withdrawals.size) {
			this.open();
			this.save();
		}
	}

	// nothing waits, no write is on its way and storage has the empty
	// journal: the background removes it once the port closes
	private closeIdle() {
		if (!this.port || this.writesOut > 0 || this.json !== EMPTY_JSON || this.withdrawals.size || !isEmptyJournal(this.options.current())) return;
		const port = this.port;
		this.port = null;
		port.disconnect();
	}
}
