"use strict";

import * as React from "react";
import {GroupRun, groupVars, labelCells} from "@helpers/tabGroups";

// How the tabs of a browser tab group sit in a window card (Window.tsx) or a
// saved window card (Session.tsx): on a band, a soft wash of the group's
// colour (css/components/tab.css).
//
// Tile views: no box and no header row. Every tile goes in a cell of its own
// (.tab-group-cell), exactly as big as the tile with its margins (in Blocks
// and Big Blocks: one cell of the card's grid), so the tiles keep their
// places; the cell draws the wash, and neighbouring cells join into one band,
// also across a line break. The run's first cell (.lead) holds the group's
// name label and the first shown tile side by side and never breaks between
// them, so the label never ends a line on its own; on the grid it spans
// --span columns, the label's cells and one for the tile.
//
// List: the group's header line and its rows go in one block that draws the
// band (.tab-group-band).
//
// Without groups nothing here adds an element: the tiles come back as they went in.

export interface BandEntry {
	// the tile or row; null when it is not on screen at all (not rendered)
	el : React.ReactElement | null;
	// the group run the tab is in
	run? : GroupRun;
	// false for a rendered tile the search hides (display: none)
	visible : boolean;
}

export function groupBand(
	entries : BandEntry[],
	list : boolean,
	// keys of the group parts, unique in the card
	prefix : string,
	// the label (tiles) or header line (list) of a run; `key`: the run's key
	head : (run : GroupRun, key : string) => React.ReactNode,
) : React.ReactNode[] {
	const out : React.ReactNode[] = [];
	// keyed by the group, not by where the run starts: a tab opened or closed
	// before it does not remount the run. A group that comes back in the
	// card (a split run) gets a count
	const runsOfGroup = new Map<number, number>();
	let i = 0;
	while (i < entries.length) {
		const run = entries[i].run;
		if (!run) {
			if (entries[i].el) out.push(entries[i].el);
			i++;
			continue;
		}
		let j = i;
		while (j < entries.length && entries[j].run === run) j++;
		const members = entries.slice(i, j).filter((e) => e.el);
		i = j;
		const seen = runsOfGroup.get(run.group.id) || 0;
		runsOfGroup.set(run.group.id, seen + 1);
		const key = prefix + run.group.id + (seen ? "_" + seen : "");
		const style = groupVars(run.group.color) as React.CSSProperties;
		if (list) {
			out.push(
				<div key={"groupband_" + key} className={"tab-group-band" + (members.some((m) => m.visible) ? "" : " empty")} style={style}>
					{head(run, key)}
					{members.map((m) => m.el)}
				</div>
			);
			continue;
		}
		// the lead cell: the label, then the tiles up to the first shown one
		const first = members.findIndex((m) => m.visible);
		let last = -1;
		members.forEach((m, k) => { if (m.visible) last = k; });
		const lead = first < 0 ? members : members.slice(0, first + 1);
		const span = labelCells(run.group.title) + (first < 0 ? 0 : 1);
		out.push(
			<div
				key={"grouplead_" + key}
				className={"tab-group-cell lead" + (first < 0 ? " alone" : "") + (last === first ? " end" : "")}
				style={{ ...style, "--span": span } as React.CSSProperties}
			>
				{head(run, key)}
				{lead.map((m) => m.el)}
			</div>
		);
		for (let k = lead.length; k < members.length; k++) {
			const m = members[k];
			out.push(
				<div
					key={"groupcell_" + m.el!.key}
					className={"tab-group-cell" + (m.visible ? "" : " hidden") + (k === last ? " end" : "")}
					style={style}
				>
					{m.el}
				</div>
			);
		}
	}
	return out;
}
