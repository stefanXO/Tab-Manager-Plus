"use strict";

import { timeAgo } from "../helpers/utils.ts";

// How recently a tab was used, for the freshness indicator at the end of a
// List view row (views/Tab.tsx, css/layout/view-list.css). Level 4 is the
// freshest, 0 is older than a week. Computed at render. The popup re-renders on
// tab events; a page that stays open (own tab, pop-out window, Firefox sidebar)
// asks nextFreshChange() when the next level change is due and renders then.
export const FRESH_STEPS = [5 * 60e3, 3600e3, 24 * 3600e3, 7 * 24 * 3600e3] as const;

export type FreshLevel = 0 | 1 | 2 | 3 | 4;

/** Level for a tab used `age` ms ago: 4 under 5 min, 3 under 1 h, 2 under a day, 1 under a week, else 0. */
export function freshness(age : number) : FreshLevel {
	if (typeof age !== "number" || isNaN(age)) return 0;
	const a = Math.max(0, age);
	for (let i = 0; i < FRESH_STEPS.length; i++) {
		if (a < FRESH_STEPS[i]) return (4 - i) as FreshLevel;
	}
	return 0;
}

export interface Freshness {
	level : FreshLevel;
	label : string;
}

/** Level + "active 3 minutes ago" for a tabs.Tab.lastAccessed; null when the browser gives none. */
export function tabFreshness(lastAccessed : number | undefined, now = Date.now()) : Freshness | null {
	if (typeof lastAccessed !== "number" || !isFinite(lastAccessed) || lastAccessed <= 0) return null;
	return { level: freshness(now - lastAccessed), label: "active " + timeAgo(lastAccessed, now) };
}

/** Ms from `now` until the first of these tabs (tabs.Tab.lastAccessed) moves to the next level, or null when none ever will. */
export function nextFreshChange(lastAccessed : Iterable<number | undefined>, now = Date.now()) : number | null {
	let soonest : number | null = null;
	for (const at of lastAccessed) {
		if (typeof at !== "number" || !isFinite(at) || at <= 0) continue;
		const age = Math.max(0, now - at);
		const step = FRESH_STEPS.find((s) => age < s);
		if (step === undefined) continue;
		const wait = step - age;
		if (soonest === null || wait < soonest) soonest = wait;
	}
	return soonest;
}

/**
 * One timer for the next freshness level change (nextFreshChange): `fire`
 * runs 50 ms after it. arm() keeps a pending deadline that is sooner than the
 * new one: a render between a level change and its timer (a header-only
 * update, which leaves the window list as it was) already sees the next step,
 * and must not push the due render back by an hour. A pending deadline that
 * is already past (the machine slept: setTimeout does not count the time
 * asleep, Date.now() does) gives way, and the render runs at once.
 * Due times are rounded up to a grid (FRESH_GRID_MS): tabs used within a few
 * seconds of each other (a restored window, a folder of bookmarks) change
 * level in the same render instead of one whole-list render each.
 */
export const FRESH_GRID_MS = 5000;
export class FreshTimer {
	private timer : ReturnType<typeof setTimeout> | undefined;
	private due = 0;
	private fire : () => void;
	private grid : number;
	constructor(fire : () => void, grid = FRESH_GRID_MS) {
		this.fire = fire;
		this.grid = grid;
	}
	arm(wait : number | null) {
		if (wait === null) return;
		const now = Date.now();
		wait = Math.ceil((now + wait) / this.grid) * this.grid - now;
		const due = now + wait + 50;
		if (this.timer !== undefined && this.due <= due) {
			if (this.due > now) return;
			// overdue: render now; that render asks for the next wait
			wait = -50;
		}
		clearTimeout(this.timer);
		this.due = now + wait + 50;
		this.timer = setTimeout(() => {
			this.timer = undefined;
			this.fire();
		}, wait + 50);
	}
	clear() {
		clearTimeout(this.timer);
		this.timer = undefined;
	}
}
