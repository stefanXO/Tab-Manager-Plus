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
	// EXPERIMENT (variants for Markus to compare, not for merge): ?coldrag=
	//   follow (default) | snap | ease | ghost | magnet | notch
	const mode = new URLSearchParams(location.search).get("coldrag") || "follow";
	const magnetic = mode === "magnet" || mode === "notch";
	const MAGNET = 14;   // px on the column width within which a full row pulls
	const marks = document.createElement("div");
	marks.className = "column-marks";
	document.body.appendChild(marks);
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

	// the widths at which n columns exactly fill the row, widest first
	function fills() : { n : number, w : number }[] {
		const out : { n : number, w : number }[] = [];
		for (let n = 1; n < 40; n++) {
			const w = Math.floor(filled(n));
			if (w < min) break;
			out.push({ n, w });
		}
		return out;
	}
	// notch: marks where the dragged edge stands when n columns fill the row
	function showMarks() {
		marks.replaceChildren();
		if (mode !== "notch") return;
		for (const f of fills()) {
			if (f.n < edgeK) continue;
			const x = left + edgeAt(grid, f.w, edgeK);
			if (x > left + grid.avail + 1) continue;
			const m = document.createElement("div");
			m.className = "column-mark";
			m.textContent = String(f.n);
			m.style.transform = `translateX(${x}px)`;
			marks.appendChild(m);
		}
	}
	// ghost: lines where the columns will be
	function showLines(count : number) {
		marks.replaceChildren();
		const track = filled(count);
		for (let i = 1; i < count; i++) {
			const g = document.createElement("div");
			g.className = "column-line";
			g.style.transform = `translateX(${left + edgeAt(grid, track, i) + grid.gap / 2}px)`;
			marks.appendChild(g);
		}
	}
	// ease: the tracks' width eases from where it is to the new count's
	let lastCount = 0;
	function easeTo(w : ColumnWidth, count : number) {
		const from = parseFloat(getComputedStyle(container).gridTemplateColumns) || filled(count);
		const to = filled(count);
		settling?.cancel();
		write(gridColumns(w));
		if (!motionOn() || Math.abs(to - from) < 1) return;
		container.classList.add("column-easing");
		const list = (px : number) => Array(count).fill(px.toFixed(2) + "px").join(" ");
		const anim = container.animate([{gridTemplateColumns: list(from)}, {gridTemplateColumns: list(to)}], {duration: SETTLE_MS, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)"});
		settling = anim;
		const tick = () => { if (settling !== anim) return; options.afterWrite?.(); if (anim.playState === "running") requestAnimationFrame(tick); };
		requestAnimationFrame(tick);
		anim.finished.then(() => { if (settling !== anim) return; settling = null; container.classList.remove("column-easing"); options.afterWrite?.(); }, () => container.classList.remove("column-easing"));
	}

	function frameStep() {
		frame = 0;
		const offset = lastX - left;
		let w = widthAtEdge(grid, offset, edgeK, min, one);
		if (magnetic && w !== "one") {
			const raw = w;
			const near = fills().find((f) => Math.abs(f.w - raw) <= MAGNET);
			if (near) w = near.w;
			handle?.classList.toggle("column-handle-held", !!near);
		}
		const count = w === "one" ? 1 : countFor(grid, w);
		current = w;
		if (mode === "snap" || mode === "ease" || mode === "ghost") {
			// the handle is the pointer; the columns fill the row (ghost: later)
			handle?.style.setProperty("transform", `translateX(${Math.min(Math.max(lastX, left + min), left + grid.avail) - 4}px)`);
			if (mode === "snap") write(gridColumns(w));
			else if (mode === "ease") { if (count !== lastCount) easeTo(w, count); }
			else if (count !== lastCount) showLines(count);
			lastCount = count;
			showCount(count, w);
			return;
		}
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
			lastCount = 0;
			showMarks();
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
		if (!moved) { requestAnimationFrame(place); return; }
		if (frame) { cancelAnimationFrame(frame); frameStep(); }
		label.classList.remove("on");
		hideTargets();
		marks.replaceChildren();
		handle?.classList.remove("column-handle-held");
		if (current != null) {
			if (mode === "snap" || mode === "ease" || mode === "ghost") { settling?.cancel(); settling = null; write(gridColumns(current)); }
			else settle(current);
			options.onChange?.(current);
		}
		if (!settling) requestAnimationFrame(place);
	}
	// double click: back to the default width
	function onReset() {
		set(null);
		options.onChange?.(null);
	}
	function set(width : ColumnWidth | null) {
		// a drag in progress wins: its own width is stored when it ends
		if (dragging) return;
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
	function onWheel(e : WheelEvent) {
		container.scrollBy({ top: e.deltaY, left: 0 });
	}

	place();

	return {
		set,
		disconnect() {
			sizes.disconnect();
			if (frame) cancelAnimationFrame(frame);
			settling?.cancel();
			for (const h of handles) h.remove();
			marks.remove();
			label.remove();
			targets.remove();
		}
	};
}
