// Drag the edge of the list view's first column to choose how wide the
// columns are, and with that how many fit. All columns of the
// list grid are one width (css/layout/view-list.css: auto-fill over
// --card-min), so one handle, on the first column's right edge, is enough.
//
// The setting is a minimum width, not a count: the same value gives 1 column
// in the 450px popup and 4 in a tab of its own, as --card-min does today.
// Dragging the handle to the right edge of the list stores "one column",
// which stays one column at any width (#302). The two settings behind it and
// what they mean: helpers/listColumns.ts. A double click on the handle goes
// back to the stylesheet's width.
//
// While dragging, every column is exactly as wide as the pointer says,
// written once per frame; a gap opens at the right until one more column
// fits. Grey boxes behind the cards on screen show where each will end up
// (the same row and column, the filled width). On release the columns ease
// out to fill the width.
//
// Layout cost: the handle, the label and the grey boxes are position:fixed
// and move by transform. The grid's geometry is read once, on pointerdown,
// never in pointermove.

import {MIN_COLUMN} from "../helpers/listColumns.ts";
const LIST_MIN = MIN_COLUMN.vertical;
import type {ColumnWidth} from "../helpers/listColumns.ts";

export interface Grid {
	avail : number   // content box width of the container (no padding, no scrollbar)
	gap : number
}

// columns that fit at a minimum width w (what auto-fill + minmax(w, 1fr) does)
export function countFor(grid : Grid, w : number) : number {
	return Math.max(1, Math.floor((grid.avail + grid.gap) / (w + grid.gap)));
}

// the pointer's distance from the content's left edge -> the stored width:
// past the last column's room (the right edge) means one column at any width
// (List only, `one`; the block layouts stop at the whole width, which is one
// column there and more in a wider window)
export function widthAt(grid : Grid, offset : number, min = LIST_MIN, one = true) : ColumnWidth {
	if (one && offset >= grid.avail - grid.gap) return "one";
	return Math.max(min, Math.round(Math.min(offset, grid.avail)));
}

// The same for the k-th column's right edge (1: the first): k columns and
// k-1 gaps lie left of the pointer. The right edge's one-column zone belongs
// to the first column's handle only; a later one stops at the whole width.
export function widthAtEdge(grid : Grid, offset : number, k : number, min = LIST_MIN, one = true) : ColumnWidth {
	if (k <= 1) return widthAt(grid, offset, min, one);
	return widthAt(grid, (offset - (k - 1) * grid.gap) / k, min, false);
}

// where the k-th column's right edge is, from the content's left edge
export function edgeAt(grid : Grid, w : number, k : number) : number {
	return k * w + (k - 1) * grid.gap;
}

// the value written to --card-min. "one" is 100%: min(100%, 100%) in the
// grid's minmax leaves room for exactly one track at any width
export function cssWidth(w : ColumnWidth) : string {
	return w === "one" ? "100%" : w + "px";
}

// Written as the container's own grid-template-columns, not as --card-min:
// a custom property is inherited, so setting it on the container restyled
// every card and tab under it (measured: ~20 ms per pointer move with 168
// tabs). grid-template-columns is not inherited: one element restyles.
export function gridColumns(w : ColumnWidth) : string {
	return `repeat(auto-fill, minmax(min(${cssWidth(w)}, 100%), 1fr))`;
}

export interface ColumnDrag {
	// the settings changed elsewhere (the options, another window, an import)
	set(width : ColumnWidth | null) : void
	// the columns may have changed with nothing else changing (Compact mode
	// in another page changes the stylesheet's width): put the handles back
	// on the column edges
	refresh() : void
	disconnect() : void
}

export interface ColumnDragOptions {
	// the stored width (null: the stylesheet's columns)
	width? : ColumnWidth | null
	// px, the narrowest column (default: the List view's)
	min? : number
	// whether the right edge means one column at any width (the List view; default true)
	oneColumn? : boolean
	// a drag ended on this width, or a double click asked for the stylesheet's (null)
	onChange? : (width : ColumnWidth | null) => void
	// right after a new width is written: the masonry spans the cards in the
	// same frame, so a card never overlaps the next one for a frame
	afterWrite? : () => void
}

const SETTLE_MS = 150;

function motionOn() : boolean {
	return !document.querySelector(".no-animations") && !matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function attachColumnDrag(container : HTMLElement, options : ColumnDragOptions = {}) : ColumnDrag {
	const min = options.min ?? LIST_MIN;
	const one = options.oneColumn ?? true;
	const saved = options.width ?? null;
	if (saved != null) container.style.gridTemplateColumns = gridColumns(saved);
	let lastWritten = saved != null ? gridColumns(saved) : "";

	// one handle on every gap between two columns (one column: on its right
	// edge), each knows which column's edge it is. A pool, reused
	const handles : HTMLElement[] = [];
	function handleAt(i : number) : HTMLElement {
		while (handles.length <= i) {
			const h = document.createElement("div");
			h.className = "column-handle";
			h.title = "Drag to change the column width";
			h.dataset.edge = String(handles.length + 1);
			// for the keyboard: a separator, the first one in the tab order
			// (Left / Right: one column more / fewer, Delete: the usual width)
			h.setAttribute("role", "separator");
			h.setAttribute("aria-orientation", "vertical");
			h.setAttribute("aria-label", "Column width: Left arrow for more columns, Right arrow for fewer, Delete for the usual width");
			h.tabIndex = handles.length === 0 ? 0 : -1;
			h.addEventListener("keydown", onKey);
			h.addEventListener("pointerdown", onDown);
			h.addEventListener("pointermove", onMove);
			h.addEventListener("pointerup", onUp);
			h.addEventListener("pointercancel", onUp);
			h.addEventListener("dblclick", onReset);
			h.addEventListener("wheel", onWheel, { passive: true });
			document.body.appendChild(h);
			handles.push(h);
		}
		return handles[i];
	}
	// the count while dragging: "3 columns"
	const label = document.createElement("div");
	label.className = "column-label";
	// the cards' final places, behind them (a pool of boxes, reused)
	const targets = document.createElement("div");
	targets.className = "column-targets";
	document.body.append(label, targets);

	// read once per gesture (or on a new width): the grid's geometry in viewport
	// px. The handle's top and bottom are the list's, in the stylesheet
	let left = 0, grid : Grid = { avail: 0, gap: 8 };
	function read() {
		const r = container.getBoundingClientRect();
		const cs = getComputedStyle(container);
		const padL = parseFloat(cs.paddingLeft), padR = parseFloat(cs.paddingRight);
		left = r.left + padL;
		grid = { avail: container.clientWidth - padL - padR, gap: parseFloat(cs.columnGap) || 8 };
		const tracks = cs.gridTemplateColumns.split(" ");
		return { first: parseFloat(tracks[0]) || grid.avail, count: Math.max(1, tracks.length) };
	}
	function place() {
		const { first, count } = read();
		// no room for two columns (the narrow popup): nothing to drag
		const none = grid.avail < 2 * min + grid.gap;
		const shown = none ? 0 : Math.max(1, count - 1);
		for (let i = 0; i < Math.max(shown, handles.length); i++) {
			const h = handleAt(i);
			h.hidden = i >= shown;
			if (i < shown) h.style.transform = `translateX(${left + edgeAt(grid, first, i + 1) + grid.gap / 2 - 4}px)`;
		}
		if (shown === 0 && handles.length === 0) handleAt(0).hidden = true;
	}
	// own tab and pop-out window: the container follows the viewport. In the
	// action popup it is --popup-width, so Chrome's 25px sizing pass does not
	// reach this observer
	// only a new width moves the handle: a height change (the window resized
	// taller) keeps the column edges where they are
	let seenWidth = container.clientWidth;
	const sizes = new ResizeObserver((entries) => {
		const width = entries[entries.length - 1].contentRect.width;
		if (dragging || width === seenWidth) return;
		seenWidth = width;
		place();
	});
	sizes.observe(container);

	let dragging = false, frame = 0, lastX = 0, current : ColumnWidth | null = saved;
	// the handle being dragged, and which column's edge it is
	let handle : HTMLElement | null = null, edgeK = 1;

	function write(css : string) {
		if (css === lastWritten) return;
		lastWritten = css;
		container.style.gridTemplateColumns = css;
		options.afterWrite?.();
	}

	// the columns exactly at the pointer's width (the "one" zone: the
	// whole width), as many as fit; the rest of the row stays empty
	function followColumns(w : ColumnWidth) : string {
		return w === "one" ? grid.avail + "px" : `repeat(auto-fill, ${w}px)`;
	}

	// On release the columns go from the pointer's width to filling the row:
	// grid-template-columns interpolates between two track lists of the same
	// length, so both ends are written as n explicit px tracks. The masonry
	// spans the cards on every frame of it.
	let settling : Animation | null = null;
	const filled = (count : number) => (grid.avail - (count - 1) * grid.gap) / count;
	function settle(w : ColumnWidth) {
		const count = w === "one" ? 1 : countFor(grid, w);
		const from = w === "one" ? grid.avail : w;
		const to = filled(count);
		settling?.cancel();
		write(gridColumns(w));
		if (!motionOn() || Math.abs(to - from) < 1) return;
		container.classList.add("column-easing");
		const list = (px : number) => Array(count).fill(px.toFixed(2) + "px").join(" ");
		const anim = container.animate([{gridTemplateColumns: list(from)}, {gridTemplateColumns: list(to)}],
			{duration: SETTLE_MS, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)"});
		settling = anim;
		const tick = () => {
			if (settling !== anim) return;
			options.afterWrite?.();
			if (anim.playState === "running") requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
		anim.finished.then(() => {
			if (settling !== anim) return;
			settling = null;
			container.classList.remove("column-easing");
			options.afterWrite?.();
			if (!dragging) place();
		}, () => container.classList.remove("column-easing"));
	}

	// Where the cards on screen land on release: the column count while
	// dragging is the final one and the grid places row-major, so a card
	// keeps its row and column; only the tracks widen to fill the row. Reads
	// the cards' boxes right after the write (the layout this frame needs
	// anyway), then moves pooled boxes (fixed, behind the list).
	function showTargets(w : ColumnWidth, count : number) {
		const track = w === "one" ? grid.avail : w;
		const fill = filled(count);
		const view = container.getBoundingClientRect();
		const boxes : [number, number, number, number][] = [];
		for (const el of Array.from(container.children) as HTMLElement[]) {
			const wide = el.classList.contains("hrCont");
			if (!wide && !el.classList.contains("window")) continue;
			const r = el.getBoundingClientRect();
			if (r.bottom < view.top || r.top > view.bottom || r.height === 0) continue;
			if (wide) continue;
			const col = Math.round((r.left - left) / (track + grid.gap));
			boxes.push([left + col * (fill + grid.gap), r.top, fill, r.height]);
		}
		while (targets.children.length < boxes.length) targets.appendChild(document.createElement("div"));
		Array.from(targets.children).forEach((el, i) => {
			const box = (el as HTMLElement).style;
			const b = boxes[i];
			if (!b) { box.display = "none"; return; }
			box.display = "";
			box.transform = `translate(${b[0]}px, ${b[1]}px)`;
			box.width = b[2] + "px";
			box.height = b[3] + "px";
		});
	}
	function hideTargets() {
		targets.replaceChildren();
	}

	function showCount(count : number, w : ColumnWidth) {
		// a text write lays the label out, even with the same text
		const text = w === "one" ? "One column" : count === 1 ? "1 column" : count + " columns";
		if (label.textContent !== text) label.textContent = text;
	}

	function frameStep() {
		frame = 0;
		const offset = lastX - left;
		const w = widthAtEdge(grid, offset, edgeK, min, one);
		const count = w === "one" ? 1 : countFor(grid, w);
		current = w;
		// on its column's edge: the pointer, held at the narrowest column
		const edge = w === "one" ? Math.min(lastX, left + grid.avail) : left + Math.min(edgeAt(grid, w, edgeK), grid.avail);
		handle?.style.setProperty("transform", `translateX(${edge - 4}px)`);
		write(followColumns(w));
		showTargets(w, count);
		showCount(count, w);
	}

	// a press that does not move (a click, the two of a double click) changes nothing
	let moved = false, downX = 0;
	function onDown(e : PointerEvent) {
		if (e.button !== 0) return;
		e.preventDefault();
		read();
		dragging = true;
		moved = false;
		downX = e.clientX;
		settling?.cancel();
		settling = null;
		handle = e.currentTarget as HTMLElement;
		edgeK = Number(handle.dataset.edge) || 1;
		handle.setPointerCapture(e.pointerId);
		handle.classList.add("dragging");
		// the others would stand where the columns were
		for (const h of handles) if (h !== handle) h.classList.add("column-handle-away");
	}
	function onMove(e : PointerEvent) {
		if (!dragging) return;
		if (!moved) {
			if (Math.abs(e.clientX - downX) < 3) return;
			moved = true;
			label.classList.add("on");
		}
		lastX = e.clientX;
		if (!frame) frame = requestAnimationFrame(frameStep);
	}
	function onUp() {
		if (!dragging) return;
		dragging = false;
		handle?.classList.remove("dragging");
		for (const h of handles) h.classList.remove("column-handle-away");
		if (!moved) {
			// a change from elsewhere came in while the handle was held still
			if (queued) { queued = false; set(queuedWidth); }
			requestAnimationFrame(place);
			return;
		}
		// a real drag wins over a change from elsewhere: its width is stored now
		queued = false;
		if (frame) { cancelAnimationFrame(frame); frameStep(); }
		label.classList.remove("on");
		hideTargets();
		if (current != null) {
			settle(current);
			options.onChange?.(current);
		}
		if (!settling) requestAnimationFrame(place);
	}
	// double click: back to the default width
	function onReset() {
		set(null);
		options.onChange?.(null);
	}
	// a change from elsewhere while the handle is pressed: applied when the
	// press ends without a drag, dropped when it ends a drag
	let queued = false, queuedWidth : ColumnWidth | null = null;
	function set(width : ColumnWidth | null) {
		if (dragging) { queued = true; queuedWidth = width; return; }
		const css = width == null ? "" : gridColumns(width);
		current = width;
		if (css === lastWritten) return;
		settling?.cancel();
		settling = null;
		lastWritten = css;
		container.style.gridTemplateColumns = css;
		options.afterWrite?.();
		requestAnimationFrame(place);
	}
	// the handle is not inside the scrolling list: hand the wheel on to it
	// (deltaMode: 0 px, 1 lines, 2 pages)
	function onWheel(e : WheelEvent) {
		const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? container.clientHeight : 1;
		container.scrollBy({ top: e.deltaY * unit, left: 0 });
	}
	// the keyboard: Left one column more (narrower), Right one fewer (wider),
	// Delete the usual width. The width stored is the one at which that many
	// columns fill the row; past one column, the List view's "one column".
	// Stored at once, as at the end of a drag
	function onKey(e : KeyboardEvent) {
		if (dragging || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
		if (e.key === "Delete") {
			e.preventDefault();
			e.stopPropagation();
			onReset();
			return;
		}
		const more = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0;
		if (!more) return;
		e.preventDefault();
		e.stopPropagation();
		const {count} = read();
		const next = current === "one" ? 1 + Math.max(0, more) : count + more;
		let w : ColumnWidth;
		if (next < 1) {
			if (!one || current === "one") return;
			w = "one";
		} else {
			const fill = Math.floor(filled(next));
			if (fill < min) return;
			w = fill;
		}
		if (w === current) return;
		settling?.cancel();
		settling = null;
		write(gridColumns(w));
		current = w;
		options.onChange?.(w);
		requestAnimationFrame(place);
	}

	place();

	return {
		set,
		refresh() { if (!dragging) requestAnimationFrame(place); },
		disconnect() {
			sizes.disconnect();
			if (frame) cancelAnimationFrame(frame);
			settling?.cancel();
			for (const h of handles) h.remove();
			label.remove();
			targets.remove();
		}
	};
}
