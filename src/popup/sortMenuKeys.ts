"use strict";

// What a key pressed in the open "Window order" menu does (views/SortMenu.tsx).
// Pure: the tests run it in Node.
//
// The menu holds the focus while it is open, and every key pressed in it stops
// at the menu: none reaches the manager's shortcuts (TabManager.checkKey: with
// tabs selected, Ctrl/Cmd+Delete would close them) or the tab cards' keyboard
// handling (statsHover.ts: an arrow key would open the card of the tab the
// keyboard cursor was on). Only Tab is let through, so the focus can leave.
// A key held with Ctrl, Cmd or Alt does nothing in the menu and is not
// cancelled: the browser's own shortcuts keep working.

export interface MenuKeyInput {
	key : string;
	ctrlKey? : boolean;
	metaKey? : boolean;
	altKey? : boolean;
	// the key is held down (auto-repeat)
	repeat? : boolean;
}

export type MenuKeyAction =
	// the focus leaves the menu, which closes it
	| { kind : "leave" }
	// closes the menu, the focus goes back to its button
	| { kind : "close" }
	// picks the order with this index (0-based) and closes the menu
	| { kind : "pick", index : number }
	// switches "Separate minimized windows"
	| { kind : "minimized" }
	// moves the focus by this many rows (wrapping), or to the first / last row
	| { kind : "move", to : "next" | "previous" | "first" | "last" }
	// acts as a click on the focused row
	| { kind : "activate" }
	| { kind : "none" };

export interface MenuKeyResult {
	action : MenuKeyAction;
	// the key goes no further than the menu
	stop : boolean;
	// the key's own effect in the browser is cancelled (scrolling, closing the popup)
	prevent : boolean;
}

const NONE : MenuKeyAction = { kind: "none" };

export function sortMenuKey(e : MenuKeyInput, orders : number) : MenuKeyResult {
	if (e.ctrlKey || e.metaKey || e.altKey) return { action: NONE, stop: true, prevent: false };
	if (e.key === "Tab") return { action: { kind: "leave" }, stop: false, prevent: false };
	if (e.key === "Escape") return { action: { kind: "close" }, stop: true, prevent: true };
	const digit = /^[1-9]$/.test(e.key) ? Number(e.key) : 0;
	if (digit >= 1 && digit <= orders) return { action: e.repeat ? NONE : { kind: "pick", index: digit - 1 }, stop: true, prevent: true };
	if (e.key === "m" || e.key === "M") return { action: e.repeat ? NONE : { kind: "minimized" }, stop: true, prevent: true };
	if (e.key === "ArrowDown") return { action: { kind: "move", to: "next" }, stop: true, prevent: true };
	if (e.key === "ArrowUp") return { action: { kind: "move", to: "previous" }, stop: true, prevent: true };
	if (e.key === "Home") return { action: { kind: "move", to: "first" }, stop: true, prevent: true };
	if (e.key === "End") return { action: { kind: "move", to: "last" }, stop: true, prevent: true };
	if (e.key === "Enter" || e.key === " ") return { action: e.repeat ? NONE : { kind: "activate" }, stop: true, prevent: true };
	// any other key (a letter, a digit past the last order): not a search, not a shortcut
	return { action: NONE, stop: true, prevent: false };
}

// the row the focus moves to: `at` is the focused row's index (-1: none), `count` the number of rows
export function menuRowAfter(at : number, count : number, to : "next" | "previous" | "first" | "last") : number {
	if (count <= 0) return -1;
	if (to === "first") return 0;
	if (to === "last") return count - 1;
	if (to === "next") return (at + 1) % count;
	return (at <= 0 ? count : at) - 1;
}
