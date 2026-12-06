// Option writes from the options page (views/TabOptions.tsx store()): the new
// value shows at once and is saved; a refused save shows the value storage
// still holds. The switches and fields stay usable while a save is on its
// way, so saves of one option can overlap: the value to go back to is the last
// one storage confirmed, and only the newest pending save of an option puts
// anything back (an older refused one is overtaken by the newer value).
export class OptionWrites<K, V> {
	private seq = 0;
	// per option with saves on the way: the newest save's number, and the
	// value storage holds
	private pending = new Map<K, { newest : number, stored : V }>();

	/** Shows `value` (`show`) and saves it; resolves true, or shows the stored value again where due and rejects with the save's error. `shown`: the value shown now. */
	async write(key : K, value : V, shown : V, show : (v : V) => void, save : (v : V) => Promise<void>) : Promise<true> {
		const id = ++this.seq;
		const p = this.pending.get(key);
		if (p) p.newest = id;
		else this.pending.set(key, { newest: id, stored: shown });
		show(value);
		try {
			await save(value);
		} catch (err) {
			const now = this.pending.get(key);
			if (now && now.newest === id) {
				this.pending.delete(key);
				show(now.stored);
			}
			throw err;
		}
		const now = this.pending.get(key);
		if (now && now.newest === id) this.pending.delete(key);
		else if (now) now.stored = value;
		return true;
	}
}
