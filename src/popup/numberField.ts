"use strict";

// The number fields of the options (tab limit, popup width and height). While
// the field is typed into it holds text that is not always a number: emptied
// to type a new value, a lone minus, letters. Only a real number reaches the
// setting, and while typing only one inside the limits (typing 6 on the way to
// 600 must not shrink the popup to 6 pixels); the field keeps the rest as a
// draft and settles on a number inside the limits when it is left.
// Before, parseInt of the emptied field stored NaN, which React then wrote
// back into the field ("The specified value "NaN" cannot be parsed") and the
// popup size took as its width. Pure, unit tested in tests/numberField.test.ts.

export interface NumberBounds {
	min? : number;
	max? : number;
}

// The whole number the typed text stands for, or null while it is not one
export function typedNumber(text : string) : number | null {
	if (!/^\s*-?\d+\s*$/.test(text)) return null;
	const n = parseInt(text, 10);
	return Number.isFinite(n) ? n : null;
}

// The number to hand over while typing: the typed whole number, but only when
// it is inside the bounds; null otherwise (the draft stays until the field is left)
export function typedInBounds(text : string, bounds : NumberBounds = {}) : number | null {
	const n = typedNumber(text);
	if (n === null) return null;
	if (bounds.min !== undefined && n < bounds.min) return null;
	if (bounds.max !== undefined && n > bounds.max) return null;
	return n;
}

// What the field settles on when it is left: a number inside the bounds
// stays, one outside is clamped to them, anything else goes back to `current`
export function settledNumber(text : string, current : number, bounds : NumberBounds = {}) : number {
	const n = typedNumber(text);
	if (n === null) return current;
	if (bounds.min !== undefined && n < bounds.min) return bounds.min;
	if (bounds.max !== undefined && n > bounds.max) return bounds.max;
	return n;
}

// The draft to keep when the field's value changes from outside while it is
// typed into: the value the draft already handed over (typing 650 stored 650)
// keeps it; any other (a refused save put the stored number back, an import)
// drops it, so the field shows the value. Otherwise the field kept showing
// the refused number and saved it again when it was left.
export function draftAfterValue(draft : string | null, value : number, bounds : NumberBounds = {}) : string | null {
	if (draft === null) return null;
	return typedInBounds(draft, bounds) === value ? draft : null;
}
// One render step of the number field (views/options/NumberOption.tsx): the
// value it last saw and its draft, given the value now. Unchanged: the same
// object back.
export function fieldAfterValue(field : { seen : number, draft : string | null }, value : number, bounds : NumberBounds = {}) : { seen : number, draft : string | null } {
	if (value === field.seen) return field;
	return { seen: value, draft: draftAfterValue(field.draft, value, bounds) };
}
// A stored setting that should be a number but is not a finite one (a NaN
// that older versions saved comes back as null) falls back to the default
export function finiteOr(value : unknown, fallback : number) : number {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

// A stored number setting as readSettings takes it: finiteOr, except that a
// whole number written as text is that number. 5.x stored the fields as
// JSON.stringify(input.value) ('"650"'), which the move to storage.local
// (../helpers/migrate.ts) parsed into the text "650"; 6.0.0 used it as is.
export function storedNumber(value : unknown, fallback : number) : number {
	if (typeof value === "string" && /^\s*-?\d+\s*$/.test(value)) return finiteOr(parseInt(value, 10), fallback);
	return finiteOr(value, fallback);
}

// The number settings that are stored in the wrong type (text from 5.x, null
// from a NaN), as the numbers readSettings takes them, for it to write back
// once: Export Settings reads storage directly. Only a key whose text is a
// whole number inside the setting's range is written back ("650" becomes 650);
// "65.5", "abc", " " and null stay as they are in storage and are repaired in
// memory only. A key that is not stored, or is a number already, is left out,
// so the write happens once and never loops.
export function repairedNumbers<K extends string>(stored : Partial<Record<K, unknown>>, defaults : Record<K, number>, ranges : Partial<Record<K, NumberBounds>> = {}) : Partial<Record<K, number>> {
	const out : Partial<Record<K, number>> = {};
	for (const key of Object.keys(defaults) as K[]) {
		const value = stored[key];
		if (typeof value !== "string") continue;
		const n = typedInBounds(value, ranges[key] ?? {});
		if (n !== null) out[key] = n;
	}
	return out;
}

// The bounds an input's min / max attributes give, for settledNumber
export function boundsOf(min? : string, max? : string) : NumberBounds {
	const bounds : NumberBounds = {};
	if (min !== undefined && min !== "") bounds.min = Number(min);
	if (max !== undefined && max !== "") bounds.max = Number(max);
	return bounds;
}
