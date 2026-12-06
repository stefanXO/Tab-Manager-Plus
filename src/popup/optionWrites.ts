// Option writes (views/TabOptions.tsx store(), the open mode, the header's
// theme, layout and filter buttons): the new value shows at once and is
// saved; a refused save shows the value storage still holds. The switches and
// fields stay usable while a save is on its way, so saves of one option can
// overlap: the value to go back to is the last one storage confirmed (or that
// another page wrote meanwhile), and only the newest pending save of an
// option puts anything back. An older refused save is overtaken by the newer
// one, whose own outcome decides what shows. storage.local settles writes in
// the order they were made (Chrome and Firefox).
//
// The page also hears its own writes back through storage.onChanged
// (views/TabManager.tsx onStorageChanged). The echo of an older save of an
// option arrives while a newer one shows (typing 12 into the tab limit saves
// 1, then 12) and must not put the older value back. Chrome sends a save's
// event before the save resolves, Firefox may send it after: echoes are
// matched by value, not by whether the save is still on its way.
// Pure apart from the callbacks: unit tested in tests/optionWrites.test.ts.

// how long the echo of a save is waited for; storage sends no event for a
// write that changes nothing
export const ECHO_MS = 5000;

const same = (a : unknown, b : unknown) : boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

export class OptionWrites<K, V> {
	private seq = 0;
	// per option with saves on the way: the newest save's number, and the
	// value storage holds
	private pending = new Map<K, { newest : number, stored : V }>();
	// per option: the values of this page's saves whose storage event has not
	// come back yet, oldest first
	private echoes = new Map<K, { id : number, value : V, at : number }[]>();

	/** Whether a save of `key` is on its way. */
	busy(key : K) : boolean {
		return this.pending.has(key);
	}

	/**
	 * Shows `value` (`show`) and saves it. Resolves true once saved, false when
	 * refused but overtaken by a newer save of the option (nothing to report);
	 * when the newest save is refused (or `show` throws), shows the stored value
	 * again and rejects with the error. `shown`: the value shown now.
	 */
	async write(key : K, value : V, shown : V, show : (v : V) => void, save : (v : V) => Promise<void>, now = Date.now()) : Promise<boolean> {
		const id = ++this.seq;
		const p = this.pending.get(key);
		if (p) p.newest = id;
		else this.pending.set(key, { newest: id, stored: shown });
		const list = this.echoes.get(key) ?? [];
		list.push({ id, value, at: now });
		this.echoes.set(key, list);
		try {
			show(value);
			await save(value);
		} catch (err) {
			// a refused save sends no event
			this.forgetEcho(key, id);
			const p = this.pending.get(key);
			if (!p || p.newest !== id) return false;
			this.pending.delete(key);
			show(p.stored);
			throw err;
		}
		const after = this.pending.get(key);
		if (after && after.newest === id) this.pending.delete(key);
		else if (after) after.stored = value;
		return true;
	}

	/**
	 * A storage event for `key` with `value` came in: whether the page should
	 * skip it. An echo of one of this page's saves that a newer save of the
	 * option followed is skipped; the echo of the newest one, and any value
	 * from elsewhere, are taken (a value from elsewhere is also what a refused
	 * save goes back to).
	 */
	skipEvent(key : K, value : V, now = Date.now()) : boolean {
		const list = (this.echoes.get(key) ?? []).filter((e) => now - e.at < ECHO_MS);
		const at = list.findIndex((e) => same(e.value, value));
		if (at < 0) {
			if (list.length) this.echoes.set(key, list);
			else this.echoes.delete(key);
			const p = this.pending.get(key);
			if (p) p.stored = value;
			return false;
		}
		const newest = at === list.length - 1;
		const rest = list.slice(at + 1);
		if (rest.length) this.echoes.set(key, rest);
		else this.echoes.delete(key);
		return !newest;
	}

	private forgetEcho(key : K, id : number) {
		const list = (this.echoes.get(key) ?? []).filter((e) => e.id !== id);
		if (list.length) this.echoes.set(key, list);
		else this.echoes.delete(key);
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
