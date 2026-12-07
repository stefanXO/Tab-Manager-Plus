// Option writes (views/TabOptions.tsx store(), the open mode, the header's
// theme, layout and filter buttons): the new value shows at once and is
// saved; a refused save shows the value storage holds. The switches and
// fields stay usable while a save is on its way, so saves of one option can
// overlap, and only the newest pending save of an option puts anything back.
// An older refused save is overtaken by the newer one, whose own outcome
// decides what shows.
//
// What storage holds is learnt from storage.onChanged (views/TabManager.tsx
// onStorageChanged hands every event to skipEvent()): events come in storage
// order, from this page's saves and from other pages alike, so the value of
// the last event is the value to go back to. A save's own result says nothing
// about order: another page may have written after it.
//
// The page hears its own saves back. The echo of an older save of an option
// arrives while a newer one shows (typing 12 into the tab limit saves 1, then
// 12) and must not put the older value back. Chrome sends a save's event
// before the save resolves, Firefox may send it after: echoes are matched by
// value, per storage key, not by whether the save is still on its way.
// Pure apart from the callbacks: unit tested in tests/optionWrites.test.ts.

// how long the echo of a save is waited for; storage sends no event for a
// write that changes nothing
export const ECHO_MS = 5000;

const same = (a : unknown, b : unknown) : boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

export interface WriteOptions<V> {
	// Date.now(), for tests
	now? : number;
	// the storage keys and values one save of the option writes (default: the
	// option's own key); an option saved as several keys (the open mode's two
	// switches) is still one value to show and to go back to
	parts? : (value : V) => Record<string, unknown>;
	// the option's value with one storage key changed (default: that value)
	merge? : (value : V, part : string, partValue : unknown) => V;
}

export class OptionWrites<K extends string, V> {
	private seq = 0;
	// per option with saves on the way: the newest save's number, and the
	// value storage holds as far as the events told
	private pending = new Map<K, { newest : number, stored : V }>();
	// per storage key: the option a pending save of it belongs to
	private owners = new Map<string, { key : K, merge : (value : V, part : string, partValue : unknown) => V }>();
	// per storage key: the values of this page's saves whose storage event has
	// not come back yet, oldest first
	private echoes = new Map<string, { id : number, value : unknown, at : number }[]>();

	/** Whether a save of `key` is on its way. */
	busy(key : K) : boolean {
		return this.pending.has(key);
	}

	/**
	 * Shows `value` (`show`) and saves it. Resolves true once saved, false when
	 * refused but overtaken by a newer save of the option (nothing to report);
	 * when the newest save is refused (or `show` throws), shows the value
	 * storage holds again and rejects with the error. `shown`: the value shown
	 * now, which is taken as the stored one until an event says otherwise.
	 */
	async write(key : K, value : V, shown : V, show : (v : V) => void, save : (v : V) => Promise<void>, opts : WriteOptions<V> = {}) : Promise<boolean> {
		const now = opts.now ?? Date.now();
		const parts = opts.parts ?? ((v : V) => ({ [key]: v }));
		const merge = opts.merge ?? ((_v : V, _part : string, partValue : unknown) => partValue as V);
		const id = ++this.seq;
		const p = this.pending.get(key);
		if (p) p.newest = id;
		else this.pending.set(key, { newest: id, stored: shown });
		const before = parts(shown);
		for (const [part, partValue] of Object.entries(parts(value))) {
			this.owners.set(part, { key, merge });
			// a key the save does not change sends no event
			if (same(before[part], partValue)) continue;
			const list = this.echoes.get(part) ?? [];
			list.push({ id, value: partValue, at: now });
			this.echoes.set(part, list);
		}
		const settle = () => {
			const p = this.pending.get(key);
			if (!p || p.newest !== id) return null;
			this.pending.delete(key);
			for (const [part, o] of [...this.owners]) if (o.key === key) this.owners.delete(part);
			return p;
		};
		try {
			show(value);
			await save(value);
		} catch (err) {
			// a refused save sends no event
			this.forgetEcho(id);
			const p = settle();
			if (!p) return false;
			show(p.stored);
			throw err;
		}
		settle();
		return true;
	}

	/**
	 * A storage event for the storage key `part` with `value` came in: whether
	 * the page should skip it. An echo of one of this page's saves that a newer
	 * save followed is skipped; the echo of the newest one, and any value from
	 * elsewhere, are taken. Every event is also the new value to go back to
	 * for a pending save of that key.
	 */
	skipEvent(part : string, value : unknown, now = Date.now()) : boolean {
		const owner = this.owners.get(part);
		const p = owner && this.pending.get(owner.key);
		if (owner && p) p.stored = owner.merge(p.stored, part, value);
		const list = (this.echoes.get(part) ?? []).filter((e) => now - e.at < ECHO_MS);
		const at = list.findIndex((e) => same(e.value, value));
		const rest = at < 0 ? list : list.slice(at + 1);
		if (rest.length) this.echoes.set(part, rest);
		else this.echoes.delete(part);
		return at >= 0 && at < list.length - 1;
	}

	private forgetEcho(id : number) {
		for (const [part, list] of [...this.echoes]) {
			const rest = list.filter((e) => e.id !== id);
			if (rest.length) this.echoes.set(part, rest);
			else this.echoes.delete(part);
		}
	}
}

// One for the page: the options and the header's buttons save the same settings
export const optionWrites = new OptionWrites<string, unknown>();

/**
 * The settings of a storage change the page should follow: those in
 * `settingKeys` that are in `changes`, except the echoes `writes` says to skip.
 */
export function followedSettings<K extends string>(changes : Record<string, { newValue? : unknown }>, settingKeys : readonly K[], writes : Pick<OptionWrites<string, unknown>, "skipEvent">, now = Date.now()) : K[] {
	return settingKeys.filter((key) => key in changes && !writes.skipEvent(key, changes[key].newValue, now));
}
