"use strict";

// The orders the open windows can be listed in (the "Window order" menu in
// the header and the option of the same name). Pure: the tests run it in Node.
//
// Only "age" (Last active) moves a window when the focus changes; every
// other order keeps the windows where they are while you switch between them.

export const WINDOW_ORDERS = ["age", "opened", "name", "color", "tabs", "position"] as const;
export type WindowOrder = typeof WINDOW_ORDERS[number];

// what the menu and the option call each order, and what its two directions
// mean: [as listed, reversed]
export const WINDOW_ORDER_LABELS : Record<WindowOrder, string> = {
	age: "Last active",
	opened: "Order opened",
	name: "Name",
	color: "Colour",
	tabs: "Tab count",
	position: "Position on screen"
};
export const WINDOW_ORDER_DIRECTIONS : Record<WindowOrder, readonly [string, string]> = {
	age: ["newest first", "oldest first"],
	opened: ["oldest first", "newest first"],
	name: ["A to Z", "Z to A"],
	color: ["palette order", "palette reversed"],
	tabs: ["most first", "fewest first"],
	position: ["left to right", "right to left"]
};

// a stored value that is not one of the orders reads as the default
export function readWindowOrder(value : unknown) : WindowOrder {
	return (WINDOW_ORDERS as readonly unknown[]).includes(value) ? value as WindowOrder : "age";
}

// the order after `order` in the menu, wrapping (the arrow keys)
export function stepWindowOrder(order : WindowOrder, by : number) : WindowOrder {
	const n = WINDOW_ORDERS.length;
	return WINDOW_ORDERS[(WINDOW_ORDERS.indexOf(order) + by % n + n) % n];
}

// What a click on `picked` in the menu stores: another order starts in its
// listed direction, the active one again flips the direction.
export function pickWindowOrder(current : { order : WindowOrder, reverse : boolean }, picked : WindowOrder) : { order : WindowOrder, reverse : boolean } {
	if (picked === current.order) return { order: picked, reverse: !current.reverse };
	return { order: picked, reverse: false };
}

// the least a window has to be for the sort
export interface OrderedWindow {
	id? : number;
	state? : string;
	left? : number;
	top? : number;
	tabs? : unknown[];
}

export interface WindowSort {
	order : WindowOrder;
	// the order's other direction
	reverse : boolean;
	// minimized windows after all the others (the list shows them in a
	// section of their own, "Minimized windows")
	minimizedLast : boolean;
	// the worker's record of window ids, most recently active first
	windowAge : readonly number[];
	// the names and colors the user gave windows, by window id
	names? : ReadonlyMap<number, string>;
	colors? : ReadonlyMap<number, string>;
}

const NAME_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

// "color7" -> 7; no color, "default" or anything else -> 0 (no color)
function colorSlot(color : string | undefined) : number {
	const m = /^color(\d+)$/.exec(color || "");
	return m ? Number(m[1]) : 0;
}

// A copy of `windows` in the order `by` asks for. Whatever the order, two
// windows that are equal in it keep their order of opening (the window id),
// so the list never depends on the order the browser handed the windows over
// in. A window without a name or a color sorts after those that have one, in
// both directions.
export function orderWindows<W extends OrderedWindow>(windows : readonly W[], by : WindowSort) : W[] {
	const dir = by.reverse ? -1 : 1;
	const id = (w : W) => w.id ?? 0;
	let compare : (a : W, b : W) => number;
	if (by.order === "age") {
		// A window the record does not know yet (-1) was just created, which
		// makes it the most recent one: the worker adds it a moment later.
		const place = new Map<number, number>();
		by.windowAge.forEach((windowId, i) => { if (!place.has(windowId)) place.set(windowId, i); });
		const at = (w : W) => place.get(id(w)) ?? -1;
		compare = (a, b) => dir * (at(a) - at(b));
	} else if (by.order === "name") {
		// read once per window, not once per comparison
		const names = new Map<W, string>();
		for (const w of windows) names.set(w, (by.names?.get(id(w)) || "").trim());
		compare = (a, b) => {
			const an = names.get(a)!, bn = names.get(b)!;
			if (!an || !bn) return an ? -1 : bn ? 1 : 0;
			return dir * NAME_COLLATOR.compare(an, bn);
		};
	} else if (by.order === "color") {
		const slots = new Map<W, number>();
		for (const w of windows) slots.set(w, colorSlot(by.colors?.get(id(w))));
		compare = (a, b) => {
			const as = slots.get(a)!, bs = slots.get(b)!;
			if (!as || !bs) return as ? -1 : bs ? 1 : 0;
			return dir * (as - bs);
		};
	} else if (by.order === "tabs") {
		const count = (w : W) => w.tabs ? w.tabs.length : 0;
		compare = (a, b) => dir * (count(b) - count(a));
	} else if (by.order === "position") {
		compare = (a, b) => dir * ((a.left ?? 0) - (b.left ?? 0) || (a.top ?? 0) - (b.top ?? 0));
	} else {
		compare = (a, b) => dir * (id(a) - id(b));
	}
	return windows.slice().sort((a, b) => {
		if (by.minimizedLast) {
			if (a.state === "minimized" && b.state !== "minimized") return 1;
			if (b.state === "minimized" && a.state !== "minimized") return -1;
		}
		// "age" keeps the browser's order for windows the record places alike
		// (two windows it does not know yet), as it always did
		return compare(a, b) || (by.order === "age" ? 0 : id(a) - id(b));
	});
}

// Where the windows are, as one string: the same string as long as no window
// was moved, opened or closed. For the browser that does not tell when a
// window moves (Firefox): the list looks at this every BOUNDS_POLL_MS while it
// is in "Position on screen" (views/TabManager.tsx pollBounds).
export const BOUNDS_POLL_MS = 2000;
export function boundsSignature(windows : readonly OrderedWindow[]) : string {
	return windows.map((w) => [w.id ?? 0, w.left ?? 0, w.top ?? 0, w.state ?? ""] as const)
		.sort((a, b) => a[0] - b[0])
		.map((w) => w.join(","))
		.join(";");
}
