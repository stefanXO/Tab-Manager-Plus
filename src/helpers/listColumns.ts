"use strict";

// The column width of the layouts that have columns (List, Blocks, Big Block),
// as settings. popup/columnDrag.ts is the handle that sets them, the options
// screen has the List view's choice:
//   listColumns          List only. "auto": as many columns as fit, "one": one
//                        column at any width (#302)
//   listColumnWidth      the narrowest a column may be, in px, per layout;
//   blocksColumnWidth    0: the stylesheet's own (it differs per layout and in
//   bigBlocksColumnWidth compact mode)
// A width, not a count: the same value gives one column in the 450px popup
// and four in a tab of its own. Pure, unit tested in tests/columnDrag.test.ts.

export const LIST_COLUMNS = ["auto", "one"] as const;
export type ListColumns = typeof LIST_COLUMNS[number];

// what the grid is given: px, or one column at any width
export type ColumnWidth = number | "one";

// the layouts with a handle, by their storage value (helpers/settings.ts LAYOUT),
// and the setting that holds each one's width
export const COLUMN_WIDTH_KEYS = {
	"vertical": "listColumnWidth",
	"blocks": "blocksColumnWidth",
	"blocks-big": "bigBlocksColumnWidth",
} as const;
export type ColumnLayout = keyof typeof COLUMN_WIDTH_KEYS;
export type ColumnWidthKey = typeof COLUMN_WIDTH_KEYS[ColumnLayout];

export function isColumnLayout(layout : string) : layout is ColumnLayout {
	return Object.prototype.hasOwnProperty.call(COLUMN_WIDTH_KEYS, layout);
}

// px: the narrowest a column may be dragged. A list line keeps a readable
// title; a block card keeps its row of window buttons on one line
export const MIN_COLUMN : { [L in ColumnLayout] : number } = {
	"vertical": 240,
	"blocks": 160,
	"blocks-big": 180,
};

export function readListColumns(value : unknown) : ListColumns {
	return value === "one" ? "one" : "auto";
}

// 0 (the stylesheet's width) or a whole number of px, never under `min`
export function readColumnWidth(value : unknown, min = MIN_COLUMN.vertical) : number {
	const n = typeof value === "number" && isFinite(value) ? Math.round(value) : 0;
	return n > 0 ? Math.max(min, n) : 0;
}

// the settings -> what the layout's grid is given (null: the stylesheet's columns)
export function columnWidthOf(layout : ColumnLayout, columns : unknown, width : unknown) : ColumnWidth | null {
	if (layout === "vertical" && readListColumns(columns) === "one") return "one";
	return readColumnWidth(width, MIN_COLUMN[layout]) || null;
}

// What a drag in the List view (or a double click: null) stores. One column
// keeps the width under it, so "Auto" in the options brings the old columns back.
export function columnSettings(w : ColumnWidth | null, storedWidth : number) : { listColumns : ListColumns, listColumnWidth : number } {
	if (w === "one") return { listColumns: "one", listColumnWidth: readColumnWidth(storedWidth) };
	return { listColumns: "auto", listColumnWidth: readColumnWidth(w ?? 0) };
}
