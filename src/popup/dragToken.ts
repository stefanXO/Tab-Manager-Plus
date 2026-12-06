"use strict";

// The token of a tab drag (DRAG_TOKEN, ./dragPayload.ts), for a drop in
// another Tab Manager page. The page that starts the drag keeps, in
// storage.session, the token with what the drag takes and when it started.
// A drop of a drag the page did not start counts only when its token, its
// tabs and the time all fit: a web page can put our drag types in a drag of
// its own, and may have read a token from one of our drags dropped on it,
// but cannot use it for other tabs, nor long after. The page that takes the
// drop removes the token (used once).
// Pure, unit tested in tests/dragToken.test.ts.

import {encodeSaved, encodeIds} from "./dragPayload.ts";
import type {TabDrag} from "./dragPayload.ts";

// a drag is over well before this, from its dragstart
export const DRAG_TOKEN_MAX_MS = 60_000;

export interface DragTokenRecord {
	token : string;
	// what the drag takes, as its drag data has it (dragDataOf)
	data : string;
	// its dragstart (Date.now())
	at : number;
}

export function dragTokenRecord(token : string, data : string, at : number) : DragTokenRecord {
	return { token, data, at };
}

// what the drop of `drag` takes, as text: the same as the drag's data
export function dragDataOf(drag : TabDrag) : string {
	return drag.kind === "saved" ? encodeSaved(drag.refs) : encodeIds(drag.ids);
}

// Whether a drop with `token` taking `data` at `now` is the drag `stored`
// (what storage.session keeps) says.
export function dragTokenAccepts(stored : unknown, token : string | undefined, data : string, now : number) : boolean {
	if (!token || !stored || typeof stored !== "object") return false;
	const r = stored as Partial<DragTokenRecord>;
	if (r.token !== token || r.data !== data || typeof r.at !== "number") return false;
	const age = now - r.at;
	return age >= 0 && age <= DRAG_TOKEN_MAX_MS;
}
