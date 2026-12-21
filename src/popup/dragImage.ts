"use strict";

// The drag image of a drag that takes several tabs (open or saved): up to
// three tab tiles stacked, the dragged one in front (titled rows in the List
// layout, icon tiles only in the layouts that show tabs as icons), and the
// number of tabs under them (css/components/drag.css). Built off screen at
// dragstart, handed to setDragImage, which takes its picture right away, and
// removed on the next task. Which tiles and how they look: ./dragPayload.ts.

import {stackLabel, StackKind} from "./dragPayload.ts";

// one tile of the stack: the favicon as a css url() value ("" for none), the
// title (titled stack only) and the favicon's tone class ("icon-mono-light"
// and so on, "" for none: css/components/tab.css), so a white or black icon
// keeps the filter its real tile gives it
export interface StackTile {
	fav : string;
	title : string;
	tone? : string;
	// the real tile's width and height as css lengths ("44.5px"): the icon
	// stack's tiles take them, since a block tile is as wide as its cell
	// (css/layout/view-blocks.css), not one fixed size
	width? : string;
	height? : string;
}

// where the pointer holds the image: inside the top left corner of the
// titled stack, so the stack and the count hang below and to the right of the
// pointer; on the middle of the front tile of an icon stack (the stack's
// padding, css/components/drag.css --pad, plus half a tile)
const HOLD : Record<StackKind, {x : number, y : number}> = {
	"titled": {x: 10, y: 10},
	"icons": {x: 15, y: 15},
	"icons-big": {x: 24, y: 24}
};

// `kind`: titled rows (the List layout) or icon tiles only (the layouts that
// show tabs as icons), see stackKind() in ./dragPayload.ts
export function setStackImage(dataTransfer : DataTransfer | null | undefined, tiles : readonly StackTile[], count : number, kind : StackKind = "titled") : void {
	if (!dataTransfer || typeof dataTransfer.setDragImage !== "function" || tiles.length === 0) return;
	const stack = document.createElement("div");
	stack.className = "drag-stack " + kind;
	stack.setAttribute("aria-hidden", "true");
	stack.style.setProperty("--layers", String(tiles.length));
	// icon tiles: the size of the dragged tile as it is on screen, and the
	// pointer on the middle of it
	let hold = HOLD[kind];
	const w = parseFloat(tiles[0].width || ""), h = parseFloat(tiles[0].height || "");
	if (kind !== "titled" && w > 0 && h > 0) {
		stack.style.setProperty("--tile-w", tiles[0].width as string);
		stack.style.setProperty("--tile-h", tiles[0].height as string);
		hold = {x: Math.round(4 + w / 2), y: Math.round(4 + h / 2)};
	}
	// back to front: the dragged tab is painted last, on top
	for (let i = tiles.length - 1; i >= 0; i--) {
		const tile = document.createElement("div");
		tile.className = "drag-tile" + (i === 0 ? "" : " behind");
		tile.style.setProperty("--depth", String(i));
		const fav = document.createElement("span");
		fav.className = "drag-fav";
		if (tiles[i].fav) fav.style.setProperty("--fav", tiles[i].fav);
		if (tiles[i].tone) fav.classList.add(tiles[i].tone as string);
		tile.append(fav);
		if (kind === "titled") {
			const title = document.createElement("span");
			title.className = "drag-title";
			title.textContent = tiles[i].title;
			tile.append(title);
		}
		stack.append(tile);
	}
	const label = document.createElement("div");
	label.className = "drag-count";
	label.textContent = stackLabel(count);
	stack.append(label);
	document.body.append(stack);
	try {
		dataTransfer.setDragImage(stack, hold.x, hold.y);
	} finally {
		setTimeout(() => stack.remove(), 0);
	}
}

// The drag image of a tab group's drag (TabGroupHeader.tsx): a card with a
// bar in the group's colour (`color`, a css colour), its name and how many
// tabs go, like the label it was dragged from (css/components/drag.css).
// The pointer holds it near its top left corner.
export function setGroupImage(dataTransfer : DataTransfer | null | undefined, name : string, color : string, count : number) : void {
	if (!dataTransfer || typeof dataTransfer.setDragImage !== "function") return;
	const card = document.createElement("div");
	card.className = "drag-group";
	card.setAttribute("aria-hidden", "true");
	card.style.setProperty("--group-color", color);
	const title = document.createElement("span");
	title.className = "drag-group-name";
	title.textContent = name;
	const tabs = document.createElement("span");
	tabs.className = "drag-group-count";
	tabs.textContent = count === 1 ? "1 tab" : stackLabel(count);
	card.append(title, tabs);
	document.body.append(card);
	try {
		dataTransfer.setDragImage(card, 10, 10);
	} finally {
		setTimeout(() => card.remove(), 0);
	}
}
