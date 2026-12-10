"use strict";

// Does a click on a window card, open or saved, do the card's own thing
// (Window.tsx: focus the window; Session.tsx: restore the saved window)? Both
// close the popup, so a click that only slipped off a tab loses the selection
// (#152). The click handlers of the tabs, the window name and the action
// icons stop the event before it reaches the card; this is asked for what is
// left: the gaps between the tiles and the icons, the card's padding, the
// title line next to the name, the free area after the last tile.
//
// 1. While selecting (a tab is selected anywhere, or Shift, Ctrl, Cmd or Alt
//    is held, the keys that make a click on a tab select it) the card does
//    nothing.
// 2. Next to a tile (within TILE_MARGIN px of one, which covers the gaps
//    between tiles in every layout and the padding beside them) and inside the
//    row of action icons the card never does anything: a click there was meant
//    for the tile or the icon.
// Everything else acts as before. Pure, unit tested in tests/cardClick.test.ts.

export const TILE_MARGIN = 10;

export interface TileRect {
	left : number;
	top : number;
	right : number;
	bottom : number;
}

export interface CardClick {
	// where the click landed (clientX / clientY)
	x : number;
	y : number;
	// a modifier key is held
	modifier : boolean;
	// how many tabs are selected, open and saved
	selected : number;
	// the click landed in the row of action icons (between two of them)
	onActions : boolean;
	// the card's tiles on screen (getBoundingClientRect)
	tiles : TileRect[];
}

export function cardClickActs(click : CardClick) : boolean {
	if (click.selected > 0 || click.modifier) return false;
	if (click.onActions) return false;
	for (const tile of click.tiles) {
		const dx = Math.max(tile.left - click.x, 0, click.x - tile.right);
		const dy = Math.max(tile.top - click.y, 0, click.y - tile.bottom);
		if (dx <= TILE_MARGIN && dy <= TILE_MARGIN) return false;
	}
	return true;
}

// The same question for a click event on a card, measured in the page
export function cardClickEventActs(e : { clientX : number, clientY : number, shiftKey : boolean, ctrlKey : boolean, metaKey : boolean, altKey : boolean, target : EventTarget | null, currentTarget : EventTarget | null }, selected : number) : boolean {
	const card = e.currentTarget as Element | null;
	const target = e.target as Element | null;
	const tiles : TileRect[] = [];
	for (const tile of Array.from(card?.querySelectorAll?.(".tab") || []) as HTMLElement[]) {
		// hidden by the search: mounted, but nowhere on screen
		if (tile.offsetParent === null) continue;
		tiles.push(tile.getBoundingClientRect());
	}
	return cardClickActs({
		x: e.clientX,
		y: e.clientY,
		modifier: e.shiftKey || e.ctrlKey || e.metaKey || e.altKey,
		selected: selected,
		onActions: !!target?.closest?.(".window-actions"),
		tiles: tiles
	});
}
