"use strict";

import type {Permissions} from "webextension-polyfill";

// Browser tab groups. Chrome has them as chrome.tabGroups, Firefox (140 and up)
// as browser.tabGroups. Chrome only shows the API after the user grants the
// optional "tabGroups" permission, so it is looked up again on every call and
// never kept. Without the API every call does nothing.

export type GroupColor = "grey" | "blue" | "red" | "yellow" | "green" | "pink" | "purple" | "cyan" | "orange";

export const GROUP_COLORS : readonly GroupColor[] =
	["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"];

export interface TabGroup {
	id : number;
	windowId : number;
	title : string;
	color : GroupColor;
	collapsed : boolean;
}

// What a saved session keeps of a group
export interface SavedTabGroup {
	id : number;
	title : string;
	color : GroupColor;
	collapsed : boolean;
}

// The groupId of a tab that is in no group
export const NO_GROUP = -1;

export const GROUPS_PERMISSION : Permissions.Permissions = { permissions: ["tabGroups"] };

// The parts of the browser objects used here, read from the globals at call time
/* eslint-disable @typescript-eslint/no-explicit-any */
function roots() : any[] {
	const g = globalThis as any;
	return [g.browser, g.chrome].filter(Boolean);
}

function api() : any {
	for (const root of roots()) if (root.tabGroups) return root.tabGroups;
	return undefined;
}

function tabsApi() : any {
	for (const root of roots()) if (root.tabs) return root.tabs;
	return undefined;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** True when the manifest lists tabGroups as an optional permission. */
export function groupsOptional() : boolean {
	for (const root of roots()) {
		try {
			const list = root.runtime?.getManifest?.().optional_permissions;
			if (Array.isArray(list) && list.includes("tabGroups")) return true;
		} catch {
			// try the next one
		}
	}
	return false;
}

/** True when the browser has the tab groups API right now. */
export function groupsAvailable() : boolean {
	return api() !== undefined;
}

/** Whether the popup uses tab groups: the API is there and, when the permission is optional, it is granted. */
export function groupsEnabled(available : boolean, optional : boolean, granted : boolean) : boolean {
	return available && (!optional || granted);
}

/** `groupsEnabled` for the browser as it is now. Never rejects. */
export async function groupsOnNow() : Promise<boolean> {
	if (!groupsAvailable()) return false;
	const optional = groupsOptional();
	return groupsEnabled(true, optional, optional && await groupsGranted());
}

async function groupsGranted() : Promise<boolean> {
	try {
		return await roots().find((root) => root.permissions?.contains).permissions.contains(GROUPS_PERMISSION);
	} catch {
		// treated as not granted
		return false;
	}
}

/**
 * Whether the user lets Tab Manager Plus use tab groups, also where the API
 * is not there (yet): a page or worker that ran while the permission was
 * given may not have it until it starts again. Never rejects.
 */
export async function groupsAllowed() : Promise<boolean> {
	return groupsOptional() ? groupsGranted() : groupsAvailable();
}

/** All groups of all windows by id; empty without the API or when it fails. */
export async function loadGroups() : Promise<Map<number, TabGroup>> {
	const groups = new Map<number, TabGroup>();
	const tabGroups = api();
	if (!tabGroups) return groups;
	try {
		const list : TabGroup[] = await tabGroups.query({});
		for (const group of list) groups.set(group.id, group);
	} catch (error) {
		console.error("Could not read the tab groups", error);
	}
	return groups;
}

/** The events that say groups changed; empty without the API. */
export function groupEvents() : { addListener : (listener : () => void) => void, removeListener : (listener : () => void) => void }[] {
	const tabGroups = api();
	if (!tabGroups) return [];
	return [tabGroups.onCreated, tabGroups.onUpdated, tabGroups.onRemoved, tabGroups.onMoved].filter(Boolean);
}

export function nextColor(color : GroupColor) : GroupColor {
	return GROUP_COLORS[(GROUP_COLORS.indexOf(color) + 1) % GROUP_COLORS.length];
}

// Close to the colours Chrome uses for its tab groups
const CSS_COLORS : Record<GroupColor, string> = {
	grey: "#5f6368",
	blue: "#1a73e8",
	red: "#d93025",
	yellow: "#f9ab00",
	green: "#188038",
	pink: "#d01884",
	purple: "#9334e6",
	cyan: "#007b83",
	orange: "#fa903e",
};

/**
 * A CSS colour for a group colour: var(--group-<name>, <hex>). A theme can
 * set --group-<name> (the dark one does where the hex is too dark on its
 * cards); without it the hex shows.
 */
export function groupCss(color : GroupColor) : string {
	const name = Object.prototype.hasOwnProperty.call(CSS_COLORS, color) ? color : "grey";
	return "var(--group-" + name + ", " + CSS_COLORS[name] + ")";
}

/**
 * The group's colours for its band and label, as CSS custom properties:
 * --group-color (groupCss), --group-wash (the band under its tiles or rows),
 * --group-fill (laid over the wash on the List view's header line under the
 * pointer) and --group-text (the name on that line; the tile views' label
 * uses the normal text colour and --group-color for its bar). The tokens per colour and theme are in
 * css/base/tokens.css and css/themes/dark.css.
 */
export function groupVars(color : GroupColor) : Record<string, string> {
	const name = Object.prototype.hasOwnProperty.call(CSS_COLORS, color) ? color : "grey";
	return {
		"--group-color": groupCss(name),
		"--group-wash": "var(--group-wash-" + name + ")",
		"--group-fill": "var(--group-fill-" + name + ")",
		"--group-text": "var(--group-text-" + name + ")",
	};
}

// a character that takes about two columns: CJK, Hangul, full-width forms, emoji
function wide(ch : string) : boolean {
	const c = ch.codePointAt(0) ?? 0;
	return (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) ||
		(c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) ||
		(c >= 0xffe0 && c <= 0xffe6) || c >= 0x1f000;
}

// how many columns a name takes: a wide character (CJK, emoji) counts as 2
function columns(name : string) : number {
	let cols = 0;
	for (const ch of name.trim()) cols += wide(ch) ? 2 : 1;
	return cols;
}

/**
 * How many tile cells a group's name label takes in the tile views: 1 for no
 * name (the label shows a dot) or a name of up to 2 columns (it fits one
 * cell on one line), else 2. A wide character (CJK, emoji) counts as 2
 * columns.
 */
export function labelCells(name : string) : 1 | 2 {
	return columns(name) <= 2 ? 1 : 2;
}

// the most columns that fit a 2-cell label on one line at the one-line size:
// Blocks and Rows (10px), Big Blocks (14px)
const ONE_LINE = { small: 7, big: 8 };

/**
 * On how many lines a 2-cell label shows the name: 1 while it fits one line
 * at the larger one-line size, else 2 at the smaller two-line size (cut after
 * the second line). `big`: Big Blocks. A 1-cell label is always 1.
 */
export function labelLines(name : string, big : boolean) : 1 | 2 {
	const cols = columns(name);
	if (cols <= 2) return 1;
	return cols <= (big ? ONE_LINE.big : ONE_LINE.small) ? 1 : 2;
}

export function groupLabel(group : { title : string }) : string {
	return group.title === "" ? "Unnamed group" : group.title;
}

export interface GroupRun {
	group : TabGroup;
	// indexes into the window's tab array; end is not part of the run
	start : number;
	end : number;
}

/**
 * The runs of neighbouring tabs that share a known group, in tab order. With
 * `shown`, a run none of whose tabs is shown (the search hides them all) is
 * left out: it gets no header.
 */
export function groupRuns<T extends { groupId? : number }>(tabs : T[], groups : ReadonlyMap<number, TabGroup>, shown? : (tab : T) => boolean) : GroupRun[] {
	const runs : GroupRun[] = [];
	// whether each run has a shown tab, by the same index
	const seen : boolean[] = [];
	let open : GroupRun | undefined;
	tabs.forEach((tab, index) => {
		const group = tab.groupId === undefined ? undefined : groups.get(tab.groupId);
		if (!group) {
			open = undefined;
			return;
		}
		if (open && open.group.id === group.id) {
			open.end = index + 1;
		} else {
			open = { group, start: index, end: index + 1 };
			runs.push(open);
			seen.push(false);
		}
		if (!shown || shown(tab)) seen[seen.length - 1] = true;
	});
	return runs.filter((_, i) => seen[i]);
}

/**
 * Whether the popup leaves the tab out because the browser has its group
 * collapsed (the popup and the browser's tab strip share that one state).
 * A selected tab is never left out, and while a search runs (`searching`)
 * neither is a tab that matches it (one that is not in `raw`, the set of
 * tabs the search does not match).
 */
export function foldedAway(
	tab : { id? : number, groupId? : number } | undefined,
	groups : ReadonlyMap<number, TabGroup>,
	selection : ReadonlySet<number>,
	searching : boolean,
	raw : ReadonlySet<number>,
) : boolean {
	if (!tab || tab.groupId === undefined || !groups.get(tab.groupId)?.collapsed) return false;
	if (tab.id === undefined) return true;
	if (selection.has(tab.id)) return false;
	return !(searching && !raw.has(tab.id));
}

/**
 * What to do with tabs that were just moved, given the tab order after the move.
 * A moved tab between two tabs of one group joins that group. A moved tab that
 * is next to a tab of its own group stays in it. A moved tab in a group with no
 * neighbour of that group leaves it, unless it is the only tab of the group in
 * the window. Neighbours can be moved tabs too.
 */
export function dropRegroup(
	order : { id : number, groupId? : number }[],
	moved : ReadonlySet<number>,
) : { join : Map<number, number[]>, leave : number[] } {
	const join = new Map<number, number[]>();
	const leave : number[] = [];
	const size = new Map<number, number>();
	for (const tab of order) {
		if (tab.groupId !== undefined && tab.groupId !== NO_GROUP) size.set(tab.groupId, (size.get(tab.groupId) ?? 0) + 1);
	}
	order.forEach((tab, index) => {
		if (!moved.has(tab.id)) return;
		const own = tab.groupId !== undefined && tab.groupId !== NO_GROUP ? tab.groupId : undefined;
		if (own !== undefined && (order[index - 1]?.groupId === own || order[index + 1]?.groupId === own)) return;
		// the nearest tabs that were not moved
		let a = index - 1;
		while (a >= 0 && moved.has(order[a].id)) a--;
		let b = index + 1;
		while (b < order.length && moved.has(order[b].id)) b++;
		const target = order[a]?.groupId;
		if (target !== undefined && target !== NO_GROUP && target === order[b]?.groupId) {
			join.set(target, [...(join.get(target) ?? []), tab.id]);
		} else if (own !== undefined && (size.get(own) ?? 0) > 1) {
			leave.push(tab.id);
		}
	});
	return { join, leave };
}

/** The groups that at least one of the tabs is in, ready to save: each once, in the order the tabs first use it. */
export function savedGroups(tabs : readonly { groupId? : number }[], groups : ReadonlyMap<number, SavedTabGroup>) : SavedTabGroup[] {
	const seen = new Set<number>();
	const saved : SavedTabGroup[] = [];
	for (const tab of tabs) {
		if (tab.groupId === undefined || seen.has(tab.groupId)) continue;
		seen.add(tab.groupId);
		const group = groups.get(tab.groupId);
		if (group) saved.push({ id: group.id, title: group.title, color: group.color, collapsed: group.collapsed });
	}
	return saved;
}

/** For each saved group, the positions of the restored tabs that were in it. */
export function restorePlan(
	tabs : { groupId? : number }[],
	saved : SavedTabGroup[] | undefined,
) : { group : SavedTabGroup, positions : number[] }[] {
	if (!saved) return [];
	const plan : { group : SavedTabGroup, positions : number[] }[] = [];
	for (const group of saved) {
		const positions : number[] = [];
		tabs.forEach((tab, index) => { if (tab.groupId === group.id) positions.push(index); });
		if (positions.length > 0) plan.push({ group, positions });
	}
	return plan;
}

/** Puts the tabs in a new group in the window; the new id. Needs tabs.group only, no permission; undefined without it. */
export async function groupNew(tabIds : number[], windowId : number) : Promise<number | undefined> {
	const tabs = tabsApi();
	if (typeof tabs?.group !== "function") return undefined;
	return tabs.group({ tabIds, createProperties: { windowId } });
}

/**
 * Puts the tabs in the group. Needs tabs.group only, which works without the
 * tabGroups permission too (Undo of a closed tab, background/closeUndo.ts).
 * `windowId`: the group's window. Only Firefox is told: it looks for the group
 * in every window that is private or not as this one is (the window in front
 * when left out), and puts a tab on the group's near side when it comes from
 * this window. Chrome finds the group by its id and refuses a window next to it.
 */
export async function groupInto(tabIds : number[], groupId : number, windowId : number) : Promise<void> {
	const tabs = tabsApi();
	if (typeof tabs?.group !== "function") return;
	// (not defined in the unit tests)
	const firefox = typeof IS_FIREFOX !== "undefined" && IS_FIREFOX;
	await tabs.group({ tabIds, groupId, ...(firefox ? { createProperties: { windowId } } : {}) });
}

/** The ids of the group's tabs as the browser has them now; `known` when it does not say. */
export async function groupTabIds(groupId : number, known : number[]) : Promise<number[]> {
	try {
		const inGroup : { id? : number }[] = await tabsApi().query({ groupId });
		return inGroup.map((tab) => tab.id).filter((id) : id is number => id !== undefined);
	} catch {
		return known;
	}
}

/** Takes the group's tabs out of it, which removes the group. Asks the browser for them; `known` is the fallback. */
export async function ungroupAll(groupId : number, known : number[]) : Promise<void> {
	if (!groupsAvailable()) return;
	const ids = await groupTabIds(groupId, known);
	if (ids.length > 0) await tabsApi().ungroup(ids);
}

/** What "Delete group" says it does, for a group of `n` tabs; `whole`: its window has no other tab. */
export function deleteGroupHelp(n : number, whole : boolean) : string {
	const what = n === 1 ? "Closes the 1 tab of this group" : "Closes the " + n + " tabs of this group";
	if (whole) return what + " and its window, which has no other tabs. Undo brings them back.";
	return what + ". Undo brings " + (n === 1 ? "it" : "them") + " back.";
}

export async function updateGroup(id : number, props : Partial<Pick<TabGroup, "title" | "color" | "collapsed">>) : Promise<void> {
	const tabGroups = api();
	if (!tabGroups) return;
	await tabGroups.update(id, props);
}

// A tab of the window a group is moved into, in the window's order
export interface MoveOrderTab {
	id : number;
	groupId? : number;
	pinned? : boolean;
}

/**
 * Where a dragged group goes: the tabGroups.move calls that put it there, as
 * the index of each (the place its first tab gets; -1: the window's end), or
 * null when the drop changes nothing. `order`: the tabs of the window dropped
 * on, in their order (the group's own tabs in it when that is its own
 * window). `gap`: where the drop marker is, counted in `order` (before the
 * tab at that index; undefined or order.length: the end).
 *
 * - A group never lands inside another group: dropped between two tabs of
 *   one, it goes before that group when the drop is in its first half,
 *   after it otherwise.
 * - Never before or between the pinned tabs: then right after the last one.
 * - Dropped inside itself, or right before or after itself: nothing.
 * - Forward in its own window it takes two moves, first to the window's end,
 *   then back: a backward move's index means the same whether or not the
 *   browser counts the group itself, and no step passes through the middle
 *   of another group.
 */
export function groupMovePlan(order : readonly MoveOrderTab[], groupId : number, gap? : number) : number[] | null {
	const n = order.length;
	let at = gap === undefined || gap > n ? n : Math.max(0, gap);
	const inGroup = (i : number, g : number) => i >= 0 && i < n && order[i].groupId === g;
	// the group's own run in this window, if it is here
	const s = order.findIndex((t) => t.groupId === groupId);
	let e = s;
	if (s >= 0) while (e < n && order[e].groupId === groupId) e++;
	const stays = () => s >= 0 && at >= s && at <= e;
	if (stays()) return null;
	// between two tabs of another group: before or after that group
	const other = at > 0 && at < n ? order[at].groupId : undefined;
	if (other !== undefined && other !== NO_GROUP && other !== groupId && inGroup(at - 1, other)) {
		let a = at, b = at;
		while (inGroup(a - 1, other)) a--;
		while (inGroup(b, other)) b++;
		at = at - a < b - at ? a : b;
	}
	// not before or between the pinned tabs
	let pinned = 0;
	while (pinned < n && order[pinned].pinned) pinned++;
	if (at < pinned) at = pinned;
	if (stays()) return null;
	if (at >= n) return [-1];
	// forward in its own window: to the end, then back to the place, which in
	// the order with the group at the end is `at` less the group's tabs
	if (s >= 0 && at > s) return [-1, at - (e - s)];
	return [at];
}

/** Moves the group to the window at `index` (its first tab's place; -1: the end). Nothing without the API. */
export async function moveGroup(groupId : number, windowId : number, index : number) : Promise<void> {
	const tabGroups = api();
	if (!tabGroups) return;
	await tabGroups.move(groupId, { windowId, index });
}

/** The group as the browser has it now; undefined when it is gone or there is no API. */
export async function getGroup(groupId : number) : Promise<TabGroup | undefined> {
	const tabGroups = api();
	if (!tabGroups) return undefined;
	try {
		return await tabGroups.get(groupId);
	} catch {
		return undefined;
	}
}

/**
 * Opens a new tab at the end of the group, in the group, in the window its
 * tabs are in (made the active tab, as the window's "Open a new tab" does). A
 * collapsed group is expanded first, so the new tab shows. If the tab cannot
 * join the group it is closed again and the error goes on. The new tab's id,
 * or undefined without the API or when the group has no tabs.
 */
export async function newTabInGroup(groupId : number) : Promise<number | undefined> {
	if (!groupsAvailable()) return undefined;
	const tabs = tabsApi();
	const inGroup : { index : number, windowId : number }[] = await tabs.query({ groupId });
	if (inGroup.length === 0) return undefined;
	const last = inGroup.reduce((max, t) => Math.max(max, t.index), -1);
	const group = await getGroup(groupId);
	if (group?.collapsed) await updateGroup(groupId, { collapsed: false });
	const made : { id? : number } = await tabs.create({ windowId: inGroup[0].windowId, index: last + 1 });
	if (made.id === undefined) return undefined;
	try {
		await groupInto([made.id], groupId, inGroup[0].windowId);
	} catch (error) {
		await tabs.remove(made.id).catch(() => {});
		throw error;
	}
	return made.id;
}

/** After tabs moved in a window: tabs between two tabs of a group join it, a tab away from the rest of its group leaves it. Never rejects. */
export async function regroupMoved(windowId : number, moved : ReadonlySet<number>) : Promise<void> {
	if (!groupsAvailable() || moved.size === 0) return;
	try {
		const tabs = tabsApi();
		const order : { id : number, groupId? : number, index : number }[] = (await tabs.query({ windowId }))
			.filter((tab : { id? : number }) => tab.id !== undefined)
			.sort((a : { index : number }, b : { index : number }) => a.index - b.index);
		const { join, leave } = dropRegroup(order, moved);
		if (leave.length > 0) await tabs.ungroup(leave);
		for (const [groupId, tabIds] of join) await groupInto(tabIds, groupId, windowId);
	} catch (error) {
		console.error("Could not regroup the moved tabs", error);
	}
}
