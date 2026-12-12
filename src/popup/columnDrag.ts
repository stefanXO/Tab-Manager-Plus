// PROTOTYPE (TAB349): drag the edge of the list view's first column to choose
// how wide the columns are, and with that how many fit. All columns of the
// list grid are one width (css/layout/view-list.css: auto-fill over
// --card-min), so one handle, on the first column's right edge, is enough.
//
// The setting is a minimum width, not a count: the same value gives 1 column
// in the 450px popup and 4 in a tab of its own, as --card-min does today.
// Dragging the handle to the right edge of the list stores "one column",
// which stays one column at any width (#302).
//
// Two ways to show the drag, picked by ?coldrag= or localStorage "tmp-coldrag":
//   follow (default) - every column is exactly as wide as the pointer says,
//           written once per frame; a gap opens at the right until one more
//           column fits. Grey boxes behind the cards on screen show where
//           each will end up (the same row and column, the filled width). On
//           release the columns ease out to fill the width.
//   ease  - the columns always fill the row; when the count changes, their
//           width eases from the old to the new one (150 ms)
//   ghost - nothing moves under the pointer; guide lines show where the
//           columns will be and the count, applied on release
//
// Layout cost: the handle and the guides are position:fixed and move by
// transform, so a pointer move that does not write --card-min costs no layout.
// The grid's geometry is read once, on pointerdown, never in pointermove.

export type ColumnWidth = number | "one";   // px, or one column at any width
export type DragMode = "follow" | "ease" | "ghost";

export const MIN_COLUMN = 240;              // px: titles stay readable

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
export function widthAt(grid : Grid, offset : number) : ColumnWidth {
	if (offset >= grid.avail - grid.gap) return "one";
	return Math.max(MIN_COLUMN, Math.round(offset));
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

// where the column edges are for a count (left edges of the gaps), for the guides
export function edgesFor(grid : Grid, count : number) : number[] {
	const track = (grid.avail - (count - 1) * grid.gap) / count;
	const out : number[] = [];
	for (let i = 1; i <= count; i++) out.push(i * track + (i - 1) * grid.gap);
	return out;
}

export interface ColumnDrag {
	disconnect() : void
}

const STORE_KEY = "tmp-listColumnWidth";

export function loadWidth() : ColumnWidth | null {
	const v = localStorage.getItem(STORE_KEY);
	if (v === "one") return "one";
	const n = Number(v);
	return v && n > 0 ? n : null;
}

// ?coldrag=, or localStorage "tmp-coldrag" for the toolbar popup (no query there)
export function dragMode() : DragMode {
	const m = new URLSearchParams(location.search).get("coldrag") || localStorage.getItem("tmp-coldrag");
	return m === "ghost" || m === "ease" ? m : "follow";
}

export interface ColumnDragOptions {
	mode? : DragMode
	// right after a new width is written: the masonry spans the cards in the
	// same frame, so a card never overlaps the next one for a frame
	afterWrite? : () => void
}

const SETTLE_MS = 150;

function motionOn() : boolean {
	return !document.querySelector(".no-animations") && !matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function attachColumnDrag(container : HTMLElement, options : ColumnDragOptions = {}) : ColumnDrag {
	const mode = options.mode || dragMode();
	const saved = loadWidth();
	if (saved != null) container.style.gridTemplateColumns = gridColumns(saved);
	let lastWritten = container.style.gridTemplateColumns;

	const handle = document.createElement("div");
	handle.className = "column-handle";
	handle.title = "Drag to change the column width";
	const guides = document.createElement("div");
	guides.className = "column-guides";
	const label = document.createElement("div");
	label.className = "column-label";
	guides.appendChild(label);
	// follow: the cards' final places, behind them (a pool of boxes, reused)
	const targets = document.createElement("div");
	targets.className = "column-targets";
	document.body.append(handle, guides, targets);

	// read once per gesture (or on a new width): the grid's geometry in viewport
	// px. The handle's top and bottom are the list's, in the stylesheet
	let left = 0, grid : Grid = { avail: 0, gap: 8 };
	function read() {
		const r = container.getBoundingClientRect();
		const cs = getComputedStyle(container);
		const padL = parseFloat(cs.paddingLeft), padR = parseFloat(cs.paddingRight);
		left = r.left + padL;
		grid = { avail: container.clientWidth - padL - padR, gap: parseFloat(cs.columnGap) || 8 };
		const first = parseFloat(cs.gridTemplateColumns) || grid.avail;
		return first;
	}
	function place() {
		const first = read();
		handle.style.transform = `translateX(${left + first + grid.gap / 2 - 4}px)`;
	}
	place();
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

	let dragging = false, frame = 0, lastX = 0, lastCount = 0, current : ColumnWidth | null = saved;

	function write(css : string) {
		if (css === lastWritten) return;
		lastWritten = css;
		container.style.gridTemplateColumns = css;
		options.afterWrite?.();
	}

	// follow: the columns exactly at the pointer's width (the "one" zone: the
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
		const from = mode === "follow" ? (w === "one" ? grid.avail : w) : filled(count);
		easeTracks(gridColumns(w), count, from);
	}
	// writes the final columns, then animates count tracks from `from` px to
	// filling the row. Going to more columns the start overflows the row for
	// a moment: the list clips sideways while it runs (.column-easing)
	function easeTracks(final : string, count : number, from : number) {
		const to = filled(count);
		settling?.cancel();
		write(final);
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

	function showGuides(count : number, w : ColumnWidth) {
		if (mode === "ghost" && count !== lastCount) {
			lastCount = count;
			// rebuild the lines only when the count changes
			guides.querySelectorAll(".column-guide").forEach((g) => g.remove());
			for (const x of edgesFor(grid, count).slice(0, -1)) {
				const g = document.createElement("div");
				g.className = "column-guide";
				g.style.transform = `translateX(${left + x + grid.gap / 2}px)`;
				guides.appendChild(g);
			}
		}
		// a text write lays the label out, even with the same text
		const text = w === "one" ? "One column" : count === 1 ? "1 column" : count + " columns";
		if (label.textContent !== text) label.textContent = text;
		lastCount = count;
	}

	function frameStep() {
		frame = 0;
		const offset = lastX - left;
		const w = widthAt(grid, offset);
		const count = w === "one" ? 1 : countFor(grid, w);
		current = w;
		// on the first column's edge: the pointer, held at the narrowest column
		const edge = w === "one" ? Math.min(lastX, left + grid.avail) : left + w;
		handle.style.transform = `translateX(${edge - 4}px)`;
		if (mode === "follow") {
			write(followColumns(w));
			showTargets(w, count);
		}
		else if (mode === "ease" && lastCount && count !== lastCount) {
			// the tracks' width right now, before the new count is written
			const now = parseFloat(getComputedStyle(container).gridTemplateColumns) || filled(lastCount);
			easeTracks(gridColumns(w), count, now);
		}
		showGuides(count, w);
	}

	function onDown(e : PointerEvent) {
		if (e.button !== 0) return;
		e.preventDefault();
		read();
		dragging = true;
		lastCount = 0;
		settling?.cancel();
		settling = null;
		lastWritten = container.style.gridTemplateColumns;
		handle.setPointerCapture(e.pointerId);
		guides.classList.add("on");
		handle.classList.add("dragging");
		lastX = e.clientX;
		frameStep();
	}
	function onMove(e : PointerEvent) {
		if (!dragging) return;
		lastX = e.clientX;
		if (!frame) frame = requestAnimationFrame(frameStep);
	}
	function onUp() {
		if (!dragging) return;
		dragging = false;
		if (frame) { cancelAnimationFrame(frame); frameStep(); }
		guides.classList.remove("on");
		handle.classList.remove("dragging");
		hideTargets();
		guides.querySelectorAll(".column-guide").forEach((g) => g.remove());
		if (current != null) {
			settle(current);
			localStorage.setItem(STORE_KEY, String(current));
		}
		if (!settling) requestAnimationFrame(place);
	}
	// double click: back to the default width
	function onReset() {
		localStorage.removeItem(STORE_KEY);
		current = null;
		settling?.cancel();
		settling = null;
		lastWritten = "";
		container.style.gridTemplateColumns = "";
		requestAnimationFrame(place);
	}
	// the handle is not inside the scrolling list: hand the wheel on to it
	function onWheel(e : WheelEvent) {
		container.scrollBy({ top: e.deltaY, left: 0 });
	}

	handle.addEventListener("pointerdown", onDown);
	handle.addEventListener("pointermove", onMove);
	handle.addEventListener("pointerup", onUp);
	handle.addEventListener("pointercancel", onUp);
	handle.addEventListener("dblclick", onReset);
	handle.addEventListener("wheel", onWheel, { passive: true });

	return {
		disconnect() {
			sizes.disconnect();
			if (frame) cancelAnimationFrame(frame);
			settling?.cancel();
			handle.remove();
			guides.remove();
			targets.remove();
		}
	};
}
