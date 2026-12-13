"use strict";

// The List view's columns as two settings (popup/columnDrag.ts is the handle
// that sets them, the options screen has the choice):
//   listColumns      "auto": as many columns as fit, "one": one column at any width (#302)
//   listColumnWidth  the narrowest a column may be, in px; 0: the stylesheet's own
// A width, not a count: the same value gives one column in the 450px popup
// and four in a tab of its own. Pure, unit tested in tests/columnDrag.test.ts.

export const LIST_COLUMNS = ["auto", "one"] as const;
export type ListColumns = typeof LIST_COLUMNS[number];

export const MIN_COLUMN = 240;              // px: titles stay readable

// what the grid is given: px, or one column at any width
export type ColumnWidth = number | "one";

export function readListColumns(value : unknown) : ListColumns {
	return value === "one" ? "one" : "auto";
}

// 0 (the stylesheet's width) or a whole number of px, never under MIN_COLUMN
export function readColumnWidth(value : unknown) : number {
	const n = typeof value === "number" && isFinite(value) ? Math.round(value) : 0;
	return n > 0 ? Math.max(MIN_COLUMN, n) : 0;
}

// the two settings -> what the grid is given (null: the stylesheet's columns)
export function columnWidthOf(columns : unknown, width : unknown) : ColumnWidth | null {
	if (readListColumns(columns) === "one") return "one";
	return readColumnWidth(width) || null;
}

// What a drag (or a double click: null) stores. One column keeps the width
// under it, so "Auto" in the options brings the old columns back.
export function columnSettings(w : ColumnWidth | null, storedWidth : number) : { listColumns : ListColumns, listColumnWidth : number } {
	if (w === "one") return { listColumns: "one", listColumnWidth: readColumnWidth(storedWidth) };
	return { listColumns: "auto", listColumnWidth: readColumnWidth(w ?? 0) };
}
