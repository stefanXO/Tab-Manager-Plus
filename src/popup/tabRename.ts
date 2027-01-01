"use strict";

// A tab that gets a new id while the page is open (tabs.onReplaced): Edge and
// some versions of Chrome do that when a tab goes to sleep. The page follows it
// in what it remembers by id, so a selected tab stays selected.
// Pure, unit tested in tests/tabRename.test.ts.

// `to` in the place of `from`
export function renameIn(ids : Set<number>, from : number, to : number) : void {
	if (!ids.has(from)) return;
	const all = [...ids].map((id) => id === from ? to : id);
	ids.clear();
	for (const id of all) ids.add(id);
}

// The new ids the page heard of. A window list asked for before the news and
// answered after it still has the old ones.
export class NewIds {
	private readonly now = new Map<number, number>();
	add(from : number, to : number) : void {
		this.now.set(from, to);
	}
	of(id : number) : number {
		for (let i = 0; i < 20 && this.now.has(id); i++) id = this.now.get(id)!;
		return id;
	}
	apply(tabs : readonly { id? : number }[]) : void {
		if (this.now.size === 0) return;
		for (const tab of tabs) if (typeof tab.id === "number") tab.id = this.of(tab.id);
	}
}
