"use strict";

// A fake browser for the pending-writes tests (tests/pendingWrites.test.ts):
// storage.local with holds, drops and refusals per caller, ports between
// pages and a background that can stop and start again, a fake clock, and a
// page wired like TabManager (PendingDeletes, SavedWrites, JournalKeeper).

import { PendingWritesBackground } from "../src/service_worker/background/pendingWritesCore.ts";
import type { PortLike } from "../src/service_worker/background/pendingWritesCore.ts";
import { JournalKeeper } from "../src/popup/journalKeeper.ts";
import type { KeeperPort } from "../src/popup/journalKeeper.ts";
import { PendingDeletes, withoutItems, goneUrls } from "../src/popup/pendingDelete.ts";
import type { PendingItem } from "../src/popup/pendingDelete.ts";
import { SavedWrites } from "../src/popup/savedWrites.ts";
import { readOutcomes, OUTCOMES_KEY } from "../src/popup/pendingJournal.ts";
import type { JournalEdit, Outcomes } from "../src/popup/pendingJournal.ts";

// lets every promise and queued delivery run
export async function idle() {
	for (let i = 0; i < 50; i++) await new Promise((ok) => setImmediate(ok));
}

const clone = <T>(v : T) : T => v === undefined ? v : JSON.parse(JSON.stringify(v));

export class Clock {
	t = 1_000_000;
	private timers : { at : number, fn : () => void, id : number }[] = [];
	private next = 1;
	now = () => this.t;
	setTimeout = (fn : () => void, ms : number) : unknown => {
		const id = this.next++;
		this.timers.push({ at: this.t + ms, fn, id });
		return id;
	};
	clearTimeout = (id : unknown) => { this.timers = this.timers.filter((x) => x.id !== id); };
	// moves the clock on, running the timers due on the way
	async advance(ms : number) {
		const end = this.t + ms;
		for (;;) {
			await idle();
			this.timers.sort((a, b) => a.at - b.at);
			const due = this.timers[0];
			if (!due || due.at > end) break;
			this.timers.shift();
			this.t = due.at;
			due.fn();
		}
		this.t = end;
		await idle();
	}
}

type Op = { op : "get" | "set" | "remove", who : string, keys : string[] | null };

export class Storage {
	data : Record<string, unknown> = {};
	private listeners : ((keys : string[]) => void)[] = [];
	// called before each operation is carried out (the test can step in)
	before : ((op : Op) => Promise<void> | void) | null = null;
	// writes of these callers are refused / lost (a closing Firefox page)
	refuse = new Set<string>();
	drop = new Set<string>();
	ops : Op[] = [];

	area(who : string) {
		return {
			get: async (keys : string[] | null) => {
				await this.step({ op: "get", who, keys });
				const out : Record<string, unknown> = {};
				for (const k of keys ?? Object.keys(this.data)) if (k in this.data) out[k] = clone(this.data[k]);
				return out;
			},
			set: async (values : Record<string, unknown>) => {
				await this.step({ op: "set", who, keys: Object.keys(values) });
				if (this.refuse.has(who)) throw new Error("QUOTA_BYTES quota exceeded");
				if (this.drop.has(who)) return new Promise<void>(() => {});
				for (const [k, v] of Object.entries(values)) this.data[k] = clone(v);
				this.changed(Object.keys(values));
			},
			remove: async (keys : string[]) => {
				await this.step({ op: "remove", who, keys });
				for (const k of keys) delete this.data[k];
				this.changed(keys);
			}
		};
	}

	onChanged(fn : (keys : string[]) => void) {
		this.listeners.push(fn);
	}

	private async step(op : Op) {
		await new Promise((ok) => setImmediate(ok));
		this.ops.push(op);
		if (this.before) await this.before(op);
	}

	private changed(keys : string[]) {
		setImmediate(() => { for (const fn of this.listeners) fn(keys); });
	}
}

class Listeners<A extends unknown[]> {
	private fns : ((...a : A) => void)[] = [];
	addListener(fn : (...a : A) => void) { this.fns.push(fn); }
	fire(...a : A) { for (const fn of this.fns) fn(...a); }
}

// one end of a port; messages and the close reach the other end in order
class End {
	readonly onMessage = new Listeners<[unknown]>();
	readonly onDisconnect = new Listeners<[]>();
	other! : End;
	open = true;
	readonly name : string;
	// how events reach this end's listeners (a frozen page defers them)
	deliver : (fn : () => void) => void = (fn) => fn();
	constructor(name : string) { this.name = name; }
	postMessage(m : unknown) {
		if (!this.open) throw new Error("Attempting to use a disconnected port object");
		const to = this.other;
		const copy = clone(m);
		setImmediate(() => to.deliver(() => { if (to.open) to.onMessage.fire(copy); }));
	}
	disconnect() {
		if (!this.open) return;
		this.open = false;
		const to = this.other;
		setImmediate(() => { if (!to.open) return; to.open = false; to.deliver(() => to.onDisconnect.fire()); });
	}
}

export class FakeBrowser {
	readonly clock = new Clock();
	readonly storage = new Storage();
	background : PendingWritesBackground | null = null;
	private bgPorts : End[] = [];
	readonly pages : Page[] = [];
	errors : unknown[] = [];
	// the background is there but closes every port at once (it cannot be reached)
	unreachable = false;
	private generation = 0;
	// new ports reach the background only on releaseConnects() (null: at once)
	heldConnects : (() => void)[] | null = null;
	releaseConnects() {
		const held = this.heldConnects || [];
		this.heldConnects = null;
		for (const fn of held) fn();
	}
	private queue : Promise<unknown> = Promise.resolve();

	constructor() {
		this.storage.onChanged((keys) => {
			this.background?.changed(keys, "local");
			for (const p of this.pages) p.storageChanged(keys);
		});
	}

	// the background starts (a new service worker: nothing in memory)
	startBackground() {
		this.queue = Promise.resolve();
		const area = this.storage.area("bg");
		// a stopped background's work that is still on its way goes nowhere
		const gen = ++this.generation;
		const alive = () => { if (gen !== this.generation) throw new Error("background stopped"); };
		this.background = new PendingWritesBackground({
			get: async (keys) => { alive(); return area.get(keys); },
			set: async (values) => { alive(); return area.set(values); },
			remove: async (keys) => { alive(); return area.remove(keys); },
			ping: async (owner) => { await idle(); return this.pages.some((p) => !p.frozen && !p.closed && p.keeper.answer({ pendingWritesOwner: owner }) !== undefined); },
			now: this.clock.now,
			setTimeout: (fn, ms) => this.clock.setTimeout(() => { if (gen === this.generation) fn(); }, ms),
			clearTimeout: this.clock.clearTimeout,
			serialized: <T>(fn : () => Promise<T>) => {
				const run = this.queue.then(fn, fn);
				this.queue = run.catch(() => {});
				return run;
			},
			error: (e) => { this.errors.push(e); }
		});
		this.background.sweepLater();
	}

	// the browser drops every port, the background lives on: both ends hear of it
	dropPorts() {
		for (const bg of this.bgPorts) {
			const page = bg.other;
			if (!bg.open) continue;
			bg.open = false;
			page.open = false;
			setImmediate(() => { bg.deliver(() => bg.onDisconnect.fire()); page.deliver(() => page.onDisconnect.fire()); });
		}
		this.bgPorts = [];
	}

	// the background stops: its ports close, its memory and timers are gone
	stopBackground() {
		this.generation++;
		this.background = null;
		for (const e of this.bgPorts) e.disconnect();
		this.bgPorts = [];
	}

	connect(name : string) : End {
		if (!this.background) throw new Error("Could not establish connection. Receiving end does not exist.");
		const page = new End(name);
		const bg = new End(name);
		page.other = bg;
		bg.other = page;
		if (this.unreachable) {
			// closed from the other end at once
			bg.disconnect();
			return page;
		}
		this.bgPorts.push(bg);
		const background = this.background;
		const deliver = () => background.connect(bg as unknown as PortLike);
		if (this.heldConnects) this.heldConnects.push(deliver);
		else setImmediate(deliver);
		return page;
	}

	openPage() : Page {
		const p = new Page(this, "page" + (this.pages.length + 1));
		this.pages.push(p);
		return p;
	}

	get sessions() : Record<string, { tabs : { index : number, url : string }[], name : string }> {
		return (this.storage.data.sessions ?? {}) as never;
	}
	get outcomes() : Outcomes {
		return readOutcomes(this.storage.data[OUTCOMES_KEY]);
	}
}

type Saved = { id? : string, name : string, color? : string, customName? : boolean, tabs : { index : number, url : string }[] };

// a Tab Manager page, wired like TabManager.tsx
export class Page {
	readonly keeper : JournalKeeper;
	readonly pending : PendingDeletes;
	readonly saved : SavedWrites<Saved>;
	readonly typed = new Map<string, JournalEdit>();
	// frozen: timers, storage events and port events wait (thaw runs them)
	frozen = false;
	closed = false;
	private deferred : { kind : "timer" | "event" | "port", fn : () => void }[] = [];
	private readonly area;
	private readonly browser : FakeBrowser;
	readonly who : string;

	constructor(browser : FakeBrowser, who : string) {
		this.browser = browser;
		this.who = who;
		this.area = browser.storage.area(who);
		const clock = browser.clock;
		this.keeper = new JournalKeeper({
			api: {
				set: (values) => this.area.set(values),
				outcomes: async () => readOutcomes((await this.area.get([OUTCOMES_KEY]))[OUTCOMES_KEY]),
				connect: (name) => {
					const end = browser.connect(name);
					end.deliver = (fn) => this.run("port", fn);
					return end as unknown as KeeperPort;
				},
				now: clock.now,
				setTimeout: (fn, ms) => clock.setTimeout(() => this.run("timer", fn), ms),
				error: (e) => { browser.errors.push(e); }
			},
			current: () => ({
				deletes: this.pending.unwritten().map((item) => ({ ...item, token: this.keeper.tokenOf(item) })),
				edits: [...this.typed.values()]
			}),
			applied: (tokens) => {
				const done = new Set(tokens);
				for (const [id, e] of [...this.typed]) if (e.token && done.has(e.token)) this.typed.delete(id);
				this.pending.forget((item) => done.has(this.keeper.tokenOf(item)));
				this.keeper.save();
			}
		});
		this.saved = new SavedWrites<Saved>({
			read: async () => ((await this.area.get(["sessions"])).sessions ?? {}) as Record<string, Saved>,
			write: (next) => this.keeper.write({ sessions: next, ...this.keeper.values() }),
			show: () => {},
			loaded: () => {}
		});
		this.pending = new PendingDeletes({
			commit: (items, sync) => {
				const change = (stored : Record<string, Saved>) => {
					const mine = this.pending.claim(items);
					const others = this.pending.hiding().filter((item) => !mine.includes(item));
					return mine.length ? withoutItems(stored, mine, others) : null;
				};
				return sync ? this.saved.writeNow(change) : this.keeper.refresh().then(() => this.saved.mutate(change));
			},
			onChange: () => this.keeper.save(),
			timers: { now: clock.now, setTimeout: (fn, ms) => clock.setTimeout(() => this.run("timer", fn), ms) as never, clearTimeout: clock.clearTimeout as never }
		});
	}

	async load() {
		await this.saved.sync();
	}

	// runs `fn` now, or when the page thaws; never once it is closed
	run(kind : "timer" | "event" | "port", fn : () => void) {
		if (this.closed) return;
		if (this.frozen) this.deferred.push({ kind, fn });
		else fn();
	}

	// The page runs again: what waited runs, `first` kind first (a countdown
	// that ran out while frozen may run before the storage events). `lose`:
	// the waiting storage events are lost.
	thaw(first : "timer" | "event" | "port" = "event", lose : boolean | ("event" | "port")[] = false) {
		const lost = lose === true ? ["event"] : lose || [];
		this.frozen = false;
		const waiting = this.deferred;
		this.deferred = [];
		const order = [...waiting.filter((d) => d.kind === first), ...waiting.filter((d) => d.kind !== first)];
		// (the storage events are the ones lost; a port's close still comes)
		for (const d of order) if (!(lost as string[]).includes(d.kind)) d.fn();
	}

	storageChanged(keys : string[]) {
		this.run("event", () => this.onStorage(keys));
	}

	private onStorage(keys : string[]) {
		if (keys.includes(OUTCOMES_KEY)) void this.area.get([OUTCOMES_KEY]).then((v) => this.keeper.outcomes(readOutcomes(v[OUTCOMES_KEY])));
		if (keys.includes("sessions")) void this.saved.sync();
	}

	// deletes saved window `id` (all of it) or its tabs at `indexes`
	delete(id : string, indexes? : number[]) : PendingItem {
		const s = this.saved.stored![id];
		const item : PendingItem = indexes
			? { id, name: s.name, tabs: indexes.length, indexes, urls: indexes.map((i) => s.tabs.find((t) => t.index === i)!.url) }
			: { id, name: s.name, tabs: s.tabs.length, urls: goneUrls(s.tabs) };
		this.pending.add(item);
		return item;
	}

	undo() {
		const groups = this.pending.groups;
		const batch = groups[groups.length - 1];
		if (batch) this.keeper.withdraw(batch.items.map((item) => this.keeper.tokenOf(item)));
		this.pending.undo();
	}

	// a name typed and not written yet (the name screen's 300 ms wait)
	type(id : string, name : string, token : string) {
		this.typed.set(id, { id, name, color: "default", customName: true, token });
		this.keeper.save();
	}

	// The page closes (pagehide flush, then gone). `drop`: its writes from
	// now on are lost (Firefox drops the work of a page that is gone).
	close(drop = false) {
		if (drop) this.browser.storage.drop.add(this.who);
		// (no keeper.dispose(): componentWillUnmount does not run on unload)
		// the name screen's pagehide write is queued, the deletes' starts now
		for (const [id, e] of [...this.typed]) {
			void this.saved.mutate((stored) => {
				if (this.typed.get(id) === e) this.typed.delete(id);
				return stored[id] ? { ...stored, [id]: { ...stored[id], name: e.name, color: e.color, customName: e.customName } } : null;
			}).catch(() => {});
		}
		this.pending.flush(true);
		this.closed = true;
		this.frozen = true;
		this.ports().forEach((p) => p.disconnect());
	}

	private ports() : End[] {
		return ((this.keeper as unknown as { port : End | null }).port ? [(this.keeper as unknown as { port : End }).port] : []);
	}
}

export function savedWindows(...specs : [string, string[]][]) : Record<string, Saved> {
	return Object.fromEntries(specs.map(([id, urls]) => [id, { id, name: id, color: "default", customName: true, tabs: urls.map((url, index) => ({ index, url })) }]));
}
