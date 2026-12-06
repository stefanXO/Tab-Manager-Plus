"use strict";

// What a Tab Manager page has not written to the saved windows yet, kept in
// storage so that it survives the page closing.
//
// A delete of saved windows or saved tabs waits for its Undo countdown
// (./pendingDelete.ts), a new name for a saved window waits a moment after
// the last key (./views/WindowOptions.tsx). The page writes them when the
// wait ends, and also as it closes (pagehide). That last write is not
// reliable: Firefox drops the work an API call still has to do once the page
// is gone, so some closes kept a deleted saved window. So the page also writes what is waiting into a journal of its own
// (`pendingWrites:<owner>`) the moment it starts waiting, a small write made
// while the page is alive, and keeps a port to the background open while the
// journal is not empty. When that port closes (the page is gone) the
// background applies the journal to the saved windows (settleJournals).
//
// The journal and the saved windows change together: every write of the
// saved windows from the page carries the journal as it is after that write
// in the same storage.local.set (one write, all or nothing), so a delete is
// never both stored and in the journal, and the background never applies one
// twice. Pure (no browser APIs), unit tested in tests/pendingJournal.test.ts;
// imported by the background, so it stays away from the window naming (its
// suffix list is big).

import { withoutItems } from "./pendingDelete.ts";
import type { PendingItem } from "./pendingDelete.ts";
import { stampUpdated } from "./savedUpdated.ts";

// storage.local key of a journal: this prefix and the owner (one per port)
export const JOURNAL_PREFIX = "pendingWrites:";
// name of the port a page keeps open while its journal holds something
export const PORT_PREFIX = "pending-writes:";
// a pending delete as the journal holds it: `token` names it on the port, so
// that an Undo can take it back there (see the background's settle)
export interface JournalDelete extends PendingItem {
	token? : string;
}

// a saved window's new name and colour, as the popup worked them out
export interface JournalEdit {
	id : string;
	name : string;
	color : string;
	customName : boolean;
}

export interface Journal {
	// deletes still counting down, or queued and not written yet
	deletes : JournalDelete[];
	// names and colours typed and not written yet
	edits : JournalEdit[];
	// when the page wrote it (ms)
	at? : number;
}

export const EMPTY_JOURNAL : Journal = { deletes: [], edits: [] };

export function journalKey(owner : string) : string {
	return JOURNAL_PREFIX + owner;
}

export function isJournalKey(key : string) : boolean {
	return key.startsWith(JOURNAL_PREFIX);
}

// the owner a port belongs to ("" for a port that is not a journal's)
export function ownerOfPort(name : string) : string {
	return name.startsWith(PORT_PREFIX) ? name.slice(PORT_PREFIX.length) : "";
}

export function isEmptyJournal(j : Journal) : boolean {
	return j.deletes.length === 0 && j.edits.length === 0;
}

const isObject = (v : unknown) : v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isText = (v : unknown) : v is string => typeof v === "string";
const isIndex = (v : unknown) : v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

// A journal as stored, tidied: only the entries that can be applied
export function readJournal(value : unknown) : Journal {
	if (!isObject(value)) return { deletes: [], edits: [] };
	const deletes : JournalDelete[] = [];
	for (const d of Array.isArray(value.deletes) ? value.deletes : []) {
		if (!isObject(d) || !isText(d.id) || !d.id) continue;
		const item : JournalDelete = { id: d.id, name: isText(d.name) ? d.name : "", tabs: typeof d.tabs === "number" ? d.tabs : 0 };
		if (d.indexes !== undefined) {
			if (!Array.isArray(d.indexes) || !d.indexes.every(isIndex)) continue;
			item.indexes = d.indexes.slice();
		}
		// the addresses guard the delete (only the tabs deleted go): when they
		// are there but cannot be read, the delete is dropped, not applied
		// without them
		if (d.urls !== undefined) {
			if (!Array.isArray(d.urls) || !d.urls.every(isText) || (item.indexes !== undefined && d.urls.length !== item.indexes.length)) continue;
			item.urls = d.urls.slice();
		}
		if (isText(d.token)) item.token = d.token;
		deletes.push(item);
	}
	const edits : JournalEdit[] = [];
	for (const e of Array.isArray(value.edits) ? value.edits : []) {
		if (!isObject(e) || !isText(e.id) || !e.id || !isText(e.name) || !isText(e.color)) continue;
		edits.push({ id: e.id, name: e.name, color: e.color, customName: !!e.customName });
	}
	const out : Journal = { deletes, edits };
	if (typeof value.at === "number") out.at = value.at;
	return out;
}

interface SavedLike {
	tabs : { index? : number, url? : string }[];
	name? : string;
	color? : string;
	customName? : boolean;
	date? : number;
	updated? : number;
}

const isSaved = (v : unknown) : v is SavedLike => isObject(v) && Array.isArray(v.tabs);

// `stored` with the names and colours of `edits` (the last one per saved
// window wins); a saved window that is gone is left out. Never changes `stored`.
export function applyEdits<T extends SavedLike>(stored : Record<string, T>, edits : readonly JournalEdit[]) : Record<string, T> {
	let out = stored;
	for (const e of edits) {
		const old = out[e.id];
		if (!isSaved(old)) continue;
		if (old.name === e.name && old.color === e.color && !!old.customName === e.customName) continue;
		out = { ...out, [e.id]: { ...old, name: e.name, color: e.color, customName: e.customName } };
	}
	return out;
}

// The deletes of several journals as one per saved window: a whole window
// once (the first), the saved tabs of a window once each by index (the
// first's address). Two pages that both hide a tab must not take it and then
// a look-alike of it (the address fallback of withoutItems).
export function mergeDeletes(deletes : readonly PendingItem[]) : PendingItem[] {
	const out : PendingItem[] = [];
	for (const d of deletes) {
		const at = out.findIndex((o) => o.id === d.id && (o.indexes === undefined) === (d.indexes === undefined));
		if (at < 0) {
			out.push({ ...d, indexes: d.indexes?.slice(), urls: d.urls?.slice() });
			if (out[out.length - 1].indexes === undefined) delete out[out.length - 1].indexes;
			if (out[out.length - 1].urls === undefined) delete out[out.length - 1].urls;
			continue;
		}
		if (d.indexes === undefined) continue;
		const o = out[at];
		const pairs = new Map<number, string | undefined>();
		o.indexes!.forEach((index, i) => pairs.set(index, o.urls?.[i]));
		d.indexes.forEach((index, i) => { if (!pairs.has(index)) pairs.set(index, d.urls?.[i]); });
		const sorted = [...pairs.entries()].sort((x, y) => x[0] - y[0]);
		o.indexes = sorted.map(([index]) => index);
		if (sorted.every(([, url]) => url !== undefined)) o.urls = sorted.map(([, url]) => url as string);
		else delete o.urls;
		o.tabs = o.indexes.length;
	}
	return out;
}

export interface Settled {
	// one storage.local.set: the saved windows (when they change) and the
	// applied journals, emptied
	set : Record<string, unknown>;
	// then removed (an empty journal is all that is left of them)
	remove : string[];
}

// What the background writes for the journals in `all` (everything
// storage.local holds) whose owner is `gone`: their edits and deletes applied
// to the saved windows, the journals emptied in the same write and removed
// after. The tabs that the deletes of the journals still alive (another page
// counting down) hide stay for their own Undo (withoutItems' `keep`). The
// deletes whose token is in `withdrawn` were taken back (Undo) before the page
// closed and are not applied. A saved tab pending in several journals goes
// once (mergeDeletes). Null when no gone owner left a journal. A journal is
// applied however old it is: the background looks for left ones every time
// it starts, so its age is the time the browser was not running.
export function settleJournals(all : Record<string, unknown>, gone : (owner : string) => boolean, now : number, withdrawn : ReadonlySet<string> = new Set()) : Settled | null {
	const dead : string[] = [];
	const deletes : PendingItem[] = [];
	const edits : JournalEdit[] = [];
	const keep : PendingItem[] = [];
	for (const key of Object.keys(all)) {
		if (!isJournalKey(key)) continue;
		const j = readJournal(all[key]);
		if (gone(key.slice(JOURNAL_PREFIX.length))) {
			dead.push(key);
			for (const d of j.deletes) {
				if (d.token !== undefined && withdrawn.has(d.token)) continue;
				const { token, ...item } = d;
				deletes.push(item);
			}
			edits.push(...j.edits);
		} else {
			keep.push(...j.deletes);
		}
	}
	if (dead.length === 0) return null;
	const set : Record<string, unknown> = {};
	const sessions = all.sessions;
	if ((deletes.length || edits.length) && isObject(sessions)) {
		const stored = sessions as Record<string, SavedLike>;
		const edited = applyEdits(stored, edits);
		// only deletes of saved windows that are there to take them
		const mine = mergeDeletes(deletes).filter((d) => isSaved(edited[d.id]));
		const next = mine.length ? stampUpdated(edited, withoutItems(edited, mine, keep), now) : edited;
		if (JSON.stringify(next) !== JSON.stringify(stored)) set.sessions = next;
	}
	if (Object.keys(set).length) for (const key of dead) set[key] = EMPTY_JOURNAL;
	return { set, remove: dead };
}
