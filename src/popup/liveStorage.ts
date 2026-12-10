"use strict";

// The storage.local values the popup shows from: read once, with everything
// else the first render needs (./boot.ts), and from then on kept as storage
// has them through storage.onChanged. Whoever writes a key (the worker
// naming a window, or re-attaching names after a browser restart; another
// popup, the own tab, the pop-out window; an import) is followed the same
// way, with no read: the event carries the new value.
//
// Before, every window card read its name and color from storage when it
// mounted, and every refresh of the list read the window order and the
// last-active times again: 117 reads to open the popup on 34 windows.
//
// A read and an event can cross. The listener is on before the read starts,
// and a key that an event changed while a read was on its way keeps the
// event's value: the event is the same as, or newer than, what the read saw.

export interface LiveChange {
	oldValue? : unknown;
	newValue? : unknown;
}

// what mark() hands to take() and changedSince()
export type LiveMark<K extends string> = ReadonlyMap<K, number>;

export class LiveStorage<K extends string> {
	readonly keys : readonly K[];
	private readonly values = new Map<K, unknown>();
	// bumps with every storage.onChanged event that names the key
	private readonly versions = new Map<K, number>();
	private readonly watchers = new Set<(keys : K[]) => void>();

	constructor(keys : readonly K[]) {
		this.keys = keys;
		for (const key of keys) this.versions.set(key, 0);
	}

	// what storage holds under `key` (undefined: nothing, or not read yet)
	get(key : K) : unknown {
		return this.values.get(key);
	}

	// the listener for storage.onChanged; add it before the first read
	readonly onChanged = (changes : Record<string, LiveChange>, area : string) => {
		if (area !== "local") return;
		const changed = this.keys.filter((key) => key in changes);
		if (changed.length === 0) return;
		for (const key of changed) {
			// a removed key has no newValue
			this.values.set(key, changes[key].newValue);
			this.versions.set(key, this.versions.get(key)! + 1);
		}
		this.tell(changed);
	}

	// taken before a read starts, and handed to take() with its answer
	mark() : LiveMark<K> {
		return new Map(this.versions);
	}

	// The answer of a storage.local.get of `keys` (all of them by default)
	// that started at `mark`: a key missing from `stored` is not in storage.
	// Keys that an event changed meanwhile keep the event's value. Returns
	// the keys taken; the watchers hear of them.
	take(stored : Record<string, unknown>, mark : LiveMark<K>, keys : readonly K[] = this.keys) : K[] {
		const taken = keys.filter((key) => this.versions.get(key) === mark.get(key));
		for (const key of taken) this.values.set(key, stored[key]);
		if (taken.length) this.tell(taken);
		return taken;
	}

	// the keys an event changed since `mark`
	changedSince(mark : LiveMark<K>) : K[] {
		return this.keys.filter((key) => this.versions.get(key) !== mark.get(key));
	}

	// `fn` is called with the keys whose value was replaced (by an event or a
	// read); returns the function that ends it
	watch(fn : (keys : K[]) => void) : () => void {
		this.watchers.add(fn);
		return () => { this.watchers.delete(fn); };
	}

	private tell(keys : K[]) {
		for (const fn of [...this.watchers]) fn(keys);
	}
}

// A stored { "<window id>": value } object as a map (what
// helpers/storage.ts getLocalStorageMap makes of it); anything else is empty.
export function idMap<V>(value : unknown) : Map<number, V> {
	const map = new Map<number, V>();
	if (!value || typeof value !== "object") return map;
	for (const [k, v] of Object.entries(value)) map.set(parseInt(k), v as V);
	return map;
}

// the stored window order (windowAge): a list of window ids, else empty
export function idList(value : unknown) : number[] {
	return value instanceof Array ? value : [];
}
