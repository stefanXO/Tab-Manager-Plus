// Option writes (views/TabOptions.tsx store(), the open mode, the header's
// theme button): the new value shows at once and is saved; a refused save
// shows the value storage still holds. The switches and fields stay usable
// while a save is on its way, so saves of one option can overlap: the value to
// go back to is the last one storage confirmed, and only the newest pending
// save of an option puts anything back. An older refused save is overtaken by
// the newer one, whose own outcome decides what shows. storage.local settles
// writes in the order they were made (Chrome and Firefox).
export class OptionWrites<K, V> {
	private seq = 0;
	// per option with saves on the way: the newest save's number, and the
	// value storage holds
	private pending = new Map<K, { newest : number, stored : V }>();

	/** Whether a save of `key` is on its way: the page's own storage events for it are older than what shows (views/TabManager.tsx onStorageChanged skips them). */
	busy(key : K) : boolean {
		return this.pending.has(key);
	}

	/**
	 * Shows `value` (`show`) and saves it. Resolves true once saved, false when
	 * refused but overtaken by a newer save of the option (nothing to report);
	 * when the newest save is refused, shows the stored value again and rejects
	 * with the save's error. `shown`: the value shown now.
	 */
	async write(key : K, value : V, shown : V, show : (v : V) => void, save : (v : V) => Promise<void>) : Promise<boolean> {
		const id = ++this.seq;
		const p = this.pending.get(key);
		if (p) p.newest = id;
		else this.pending.set(key, { newest: id, stored: shown });
		show(value);
		try {
			await save(value);
		} catch (err) {
			const now = this.pending.get(key);
			if (!now || now.newest !== id) return false;
			this.pending.delete(key);
			show(now.stored);
			throw err;
		}
		const now = this.pending.get(key);
		if (now && now.newest === id) this.pending.delete(key);
		else if (now) now.stored = value;
		return true;
	}
}

// One for the page: the options and the header's theme button save the same
// settings
export const optionWrites = new OptionWrites<string, unknown>();