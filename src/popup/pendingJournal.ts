"use strict";

// What a Tab Manager page has not written to the saved windows yet, kept in
// storage so that it survives the page closing.
//
// A delete of saved windows or saved tabs waits for its Undo countdown
// (./pendingDelete.ts), a new name for a saved window waits a moment after
// the last key (./views/WindowOptions.tsx). The page writes them when the
// wait ends, and also as it closes (pagehide). That last write is not
// reliable: Firefox drops the work an API call still has to do once the page
// is gone, so some closes kept a deleted saved window. So the page also
// writes what is waiting into a journal of its own (`pendingWrites:<owner>`,
// one owner for the page's whole life) the moment it starts waiting, a small
// write made while the page is alive, and keeps a port to the background open
// while the journal is not empty (./journalKeeper.ts).
//
// Who decides what happens to a journal entry: while the page lives, it
// writes its own changes, and every such write carries its journal as it is
// after that write in the same storage.local.set (one write, all or nothing),
// so a change is never both stored and in the journal. Once the page is gone
// only the background applies or drops what its journal still holds
// (../service_worker/background/pendingWritesCore.ts), and records each
// outcome by token in a ledger only it writes (`pendingOutcomes`): an Undo
// the page sent on its port, a delete or name it applied. Nothing is applied
// twice, and an Undo the background heard of is never turned into a delete,
// even when the page's own write of it is lost or the background stops.
//
// Pure (no browser APIs), unit tested in tests/pendingJournal.test.ts;
// imported by the background, so it stays away from the window naming (its
// suffix list is big).

import { withoutItems } from "./pendingDelete.ts";
import type { PendingItem } from "./pendingDelete.ts";
import { stampUpdated } from "./savedUpdated.ts";

// storage.local key of a journal: this prefix and the owner (one per page)
export const JOURNAL_PREFIX = "pendingWrites:";
// name of the port a page keeps open while its journal holds something:
// this prefix, the owner, ":" and the port's number (epoch: 1 for the page's
// first port, one more for each port opened after one closed)
export const PORT_PREFIX = "pending-writes:";
// storage.local key of the ledger of outcomes (only the background writes it)
export const OUTCOMES_KEY = "pendingOutcomes";
// runtime message key the background asks an open page with: is the journal
// of this owner yours? (only that page answers, true)
export const PING_KEY = "pendingWritesOwner";
// how many outcomes the ledger keeps (the newest): about 30 KB when full,
// written whole on every Undo the background hears of and every settle. A
// page frozen while 500 newer outcomes were recorded, whose storage event
// was lost too, no longer finds its tokens: a partial delete of it the
// background applied would be applied again when it wakes (by address,
// maybe a look-alike tab). Not handled: 500 Undos and closes while a page
// sleeps.
export const MAX_OUTCOMES = 500;

// a pending delete as the journal holds it: `token` names it on the port (an
// Undo takes it back there) and in the ledger
export interface JournalDelete extends PendingItem {
	token? : string;
}

// a saved window's new name and colour, as the popup worked them out;
// `token` names this very edit in the ledger
export interface JournalEdit {
	id : string;
	name : string;
	color : string;
	customName : boolean;
	token? : string;
}

export interface Journal {
	// deletes still counting down, or queued and not written yet
	deletes : JournalDelete[];
	// names and colours typed and not written yet
	edits : JournalEdit[];
	// the number of the port that was open when the page wrote it: the
	// background applies it when that port (or a later one) closed
	epoch? : number;
	// when the page wrote it (ms)
	at? : number;
}

// What became of a token: "applied" by the background (the page was gone),
// or "withdrawn" (an Undo the page sent on its port)
export type Outcome = "applied" | "withdrawn";
export interface OutcomeEntry {
	o : Outcome;
	at : number;
	// for REPAIR_MS after it was applied: a whole saved window it deleted
	// (`w`) or the name it set (`e`), applied again when a late write of a
	// page that closed takes it back (settleJournals `repairSince`)
	w? : { id : string, urls? : string[] };
	e? : { id : string, name : string, color : string, customName : boolean, was? : Look };
}
// a saved window's name, colour and custom-name flag
export interface Look {
	name : string;
	color : string;
	customName : boolean;
}
// how long the ledger keeps what an applied entry did
export const REPAIR_MS = 60000;
export type Outcomes = Record<string, OutcomeEntry>;

export const EMPTY_JOURNAL : Journal = { deletes: [], edits: [] };

export function journalKey(owner : string) : string {
	return JOURNAL_PREFIX + owner;
}

export function isJournalKey(key : string) : boolean {
	return key.startsWith(JOURNAL_PREFIX);
}

export function portName(owner : string, epoch : number) : string {
	return PORT_PREFIX + owner + ":" + epoch;
}

// the owner and number of a port (null for a port that is not a journal's)
export function portOf(name : string) : { owner : string, epoch : number } | null {
	if (!name.startsWith(PORT_PREFIX)) return null;
	const rest = name.slice(PORT_PREFIX.length);
	const at = rest.lastIndexOf(":");
	if (at <= 0) return null;
	const epoch = Number(rest.slice(at + 1));
	if (!Number.isInteger(epoch) || epoch < 0) return null;
	return { owner: rest.slice(0, at), epoch };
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
		const edit : JournalEdit = { id: e.id, name: e.name, color: e.color, customName: !!e.customName };
		if (isText(e.token)) edit.token = e.token;
		edits.push(edit);
	}
	const out : Journal = { deletes, edits };
	if (typeof value.epoch === "number") out.epoch = value.epoch;
	if (typeof value.at === "number") out.at = value.at;
	return out;
}

// The ledger as stored, tidied
export function readOutcomes(value : unknown) : Outcomes {
	const out : Outcomes = {};
	if (!isObject(value)) return out;
	for (const [token, e] of Object.entries(value)) {
		if (!isObject(e) || (e.o !== "applied" && e.o !== "withdrawn")) continue;
		const entry : OutcomeEntry = { o: e.o, at: typeof e.at === "number" ? e.at : 0 };
		const w = e.w as Record<string, unknown> | undefined;
		if (isObject(w) && isText(w.id) && (w.urls === undefined || (Array.isArray(w.urls) && w.urls.every(isText)))) entry.w = w.urls ? { id: w.id, urls: (w.urls as string[]).slice() } : { id: w.id };
		const ed = e.e as Record<string, unknown> | undefined;
		if (isObject(ed) && isText(ed.id) && isText(ed.name) && isText(ed.color)) {
			entry.e = { id: ed.id, name: ed.name, color: ed.color, customName: !!ed.customName };
			const was = ed.was as Record<string, unknown> | undefined;
			if (isObject(was) && isText(was.name) && isText(was.color)) entry.e.was = { name: was.name, color: was.color, customName: !!was.customName };
		}
		out[token] = entry;
	}
	return out;
}

// `ledger` with `tokens` recorded as `o` (a token that has an outcome keeps
// it: an applied delete cannot be withdrawn any more, and the other way
// round), with what each did (`did`, kept REPAIR_MS), the newest MAX_OUTCOMES
// kept. Null when nothing changes.
export function recordOutcomes(ledger : Outcomes, tokens : readonly string[], o : Outcome, now : number, did? : ReadonlyMap<string, Pick<OutcomeEntry, "w" | "e">>) : Outcomes | null {
	const fresh = tokens.filter((t) => !(t in ledger));
	if (fresh.length === 0) return null;
	const out : Outcomes = {};
	// what older entries did is not kept past REPAIR_MS
	for (const [t, e] of Object.entries(ledger)) out[t] = (e.w || e.e) && now - e.at > REPAIR_MS ? { o: e.o, at: e.at } : e;
	for (const t of fresh) out[t] = { o, at: now, ...(did?.get(t) || {}) };
	const keys = Object.keys(out);
	if (keys.length <= MAX_OUTCOMES) return out;
	keys.sort((a, b) => out[b].at - out[a].at);
	return Object.fromEntries(keys.slice(0, MAX_OUTCOMES).map((k) => [k, out[k]]));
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
// window wins); a saved window that is gone is left out. An edit with
// `onlyIf` applies only while the window still looks like that (a name set
// again after a late write took it back, not over a newer rename). Never
// changes `stored`.
export function applyEdits<T extends SavedLike>(stored : Record<string, T>, edits : readonly (JournalEdit & { onlyIf? : Look })[]) : Record<string, T> {
	let out = stored;
	for (const e of edits) {
		const old = out[e.id];
		if (!isSaved(old)) continue;
		if (e.onlyIf && !(old.name === e.onlyIf.name && old.color === e.onlyIf.color && !!old.customName === e.onlyIf.customName)) continue;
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
	// ledger with the tokens applied; empty when nothing is to be written
	set : Record<string, unknown>;
	// the journals of the owners gone, removed after (once they are what was
	// read: a late write of the page is settled again)
	remove : string[];
	// the tokens this applies
	applied : string[];
}

// What the background writes for the journals in `all` (everything
// storage.local holds) that `dead` says are left by a page that is gone:
// their edits and deletes applied to the saved windows and the ledger
// (OUTCOMES_KEY) told so, in one write; the journals removed after. A token
// taken back (an Undo in the ledger, or in `withdrawn`: heard of and not
// recorded yet) is never applied. One the ledger has as applied is applied
// again when it can be, without harm: a name, a whole saved window (gone
// already, or the same tabs again). A page's write that lands late, from a
// copy without them (the name screen's write and the deletes' write of a
// closing page are two writes), would otherwise take them back for good.
// Saved tabs it applied are not taken again (by address that could take a
// look-alike). `repairSince`: a late write of a page that closed landed
// (a write from its copy, which may not have what the background applied
// since): the whole saved windows and the names the ledger has as applied
// since then are applied again too (not saved tabs). The tabs that the
// deletes of the journals still alive (another page counting down) hide stay
// for their own Undo (withoutItems' `keep`). A saved tab pending in several
// journals goes once (mergeDeletes). Null when no journal is dead. A journal
// is applied however old it is: the background looks for left ones every time
// it starts, so its age is the time the browser was not running.
export function settleJournals(all : Record<string, unknown>, dead : (owner : string, journal : Journal) => boolean, now : number, withdrawn : ReadonlySet<string> = new Set(), repairSince? : number) : Settled | null {
	const ledger = readOutcomes(all[OUTCOMES_KEY]);
	const undone = (token : string | undefined) => token !== undefined && (ledger[token]?.o === "withdrawn" || withdrawn.has(token));
	const settled = (token : string | undefined) => token !== undefined && (token in ledger || withdrawn.has(token));
	const remove : string[] = [];
	const applied : string[] = [];
	const deletes : PendingItem[] = [];
	const edits : (JournalEdit & { onlyIf? : Look })[] = [];
	// what each token applied did (for the ledger)
	const did = new Map<string, Pick<OutcomeEntry, "w" | "e">>();
	if (repairSince !== undefined) {
		for (const [t, e] of Object.entries(ledger)) {
			if (e.o !== "applied" || e.at < repairSince || withdrawn.has(t)) continue;
			if (e.w) deletes.push({ id: e.w.id, name: "", tabs: e.w.urls?.length ?? 0, ...(e.w.urls ? { urls: e.w.urls } : {}) });
			// only where the late write put back what was there before
			if (e.e?.was) edits.push({ id: e.e.id, name: e.e.name, color: e.e.color, customName: e.e.customName, onlyIf: e.e.was });
		}
	}
	const keep : PendingItem[] = [];
	for (const key of Object.keys(all)) {
		if (!isJournalKey(key)) continue;
		const j = readJournal(all[key]);
		if (dead(key.slice(JOURNAL_PREFIX.length), j)) {
			remove.push(key);
			for (const d of j.deletes) {
				if (d.indexes === undefined ? undone(d.token) : settled(d.token)) continue;
				const { token, ...item } = d;
				deletes.push(item);
				if (token !== undefined) {
					applied.push(token);
					if (item.indexes === undefined) did.set(token, { w: item.urls ? { id: item.id, urls: item.urls.slice() } : { id: item.id } });
				}
			}
			for (const e of j.edits) {
				if (undone(e.token)) continue;
				const { token, ...edit } = e;
				// applied already: again only where a late write took it back
				if (token !== undefined && token in ledger) {
					const was = ledger[token].e?.was;
					if (was) edits.push({ ...edit, onlyIf: was });
					continue;
				}
				edits.push(edit);
				if (token !== undefined) {
					applied.push(token);
					const old = isObject(all.sessions) ? (all.sessions as Record<string, SavedLike>)[edit.id] : undefined;
					did.set(token, { e: { ...edit, ...(isSaved(old) ? { was: { name: old.name ?? "", color: old.color ?? "", customName: !!old.customName } } : {}) } });
				}
			}
		} else {
			keep.push(...j.deletes.filter((d) => !settled(d.token)));
		}
	}
	if (remove.length === 0) return null;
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
	// the Undos heard of are recorded with them: they hold after a restart
	const withUndos = recordOutcomes(ledger, [...withdrawn], "withdrawn", now) || ledger;
	const recorded = recordOutcomes(withUndos, applied, "applied", now, did) || withUndos;
	if (recorded !== ledger) set[OUTCOMES_KEY] = recorded;
	return { set, remove, applied };
}
