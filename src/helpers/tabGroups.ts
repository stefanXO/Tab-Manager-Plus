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
	let granted = false;
	if (optional) {
		try {
			granted = await roots().find((root) => root.permissions?.contains).permissions.contains(GROUPS_PERMISSION);
		} catch {
			// treated as not granted
		}
	}
	return groupsEnabled(true, optional, granted);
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

// The groups the user folded in the popup, kept for this browser session
export const COLLAPSED_KEY = "collapsedTabGroups";

/** The folded group ids from what storage gave; empty for anything but a list. */
export function collapsedFromStored(v : unknown) : Set<number> {
	if (!Array.isArray(v)) return new Set();
	return new Set(v.filter((id) : id is number => typeof id === "number"));
}

// storage.session of the browser object that has it, or undefined
/* eslint-disable @typescript-eslint/no-explicit-any */
function sessionStorage() : any {
	for (const root of roots()) if (root.storage?.session) return root.storage.session;
	return undefined;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** The folded group ids; empty without the tab groups API (nothing is read then), or when storage.session is missing or fails. */
export async function readCollapsed() : Promise<Set<number>> {
	const area = groupsAvailable() ? sessionStorage() : undefined;
	if (!area) return new Set();
	try {
		return collapsedFromStored((await area.get(COLLAPSED_KEY))[COLLAPSED_KEY]);
	} catch (error) {
		console.error("Could not read the folded tab groups", error);
		return new Set();
	}
}

/** Keeps the folded group ids; a failure is logged. */
export async function writeCollapsed(ids : ReadonlySet<number>) : Promise<void> {
	const area = sessionStorage();
	if (!area) return;
	try {
		await area.set({ [COLLAPSED_KEY]: [...ids] });
	} catch (error) {
		console.error("Could not keep the folded tab groups", error);
	}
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

/** Whether the popup hides the tab because its group is folded in the list; a selected tab is never hidden. */
export function foldedAway(
	tab : { id? : number, groupId? : number } | undefined,
	groups : ReadonlyMap<number, TabGroup>,
	collapsed : ReadonlySet<number>,
	selection : ReadonlySet<number>,
) : boolean {
	if (!tab || tab.groupId === undefined || !collapsed.has(tab.groupId) || !groups.has(tab.groupId)) return false;
	return tab.id === undefined || !selection.has(tab.id);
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
export function savedGroups(tabs : { groupId? : number }[], groups : Map<number, TabGroup>) : SavedTabGroup[] {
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

/** Puts the tabs in a new group in the window; the new id, or undefined without the API. */
export async function groupNew(tabIds : number[], windowId : number) : Promise<number | undefined> {
	if (!groupsAvailable()) return undefined;
	return tabsApi().group({ tabIds, createProperties: { windowId } });
}

export async function groupInto(tabIds : number[], groupId : number) : Promise<void> {
	if (!groupsAvailable()) return;
	await tabsApi().group({ tabIds, groupId });
}

/** Takes the group's tabs out of it, which removes the group. Asks the browser for them; `known` is the fallback. */
export async function ungroupAll(groupId : number, known : number[]) : Promise<void> {
	if (!groupsAvailable()) return;
	const tabs = tabsApi();
	let ids = known;
	try {
		const inGroup : { id? : number }[] = await tabs.query({ groupId });
		ids = inGroup.map((tab) => tab.id).filter((id) : id is number => id !== undefined);
	} catch {
		// keep the known ids
	}
	if (ids.length > 0) await tabs.ungroup(ids);
}

export async function updateGroup(id : number, props : Partial<Pick<TabGroup, "title" | "color" | "collapsed">>) : Promise<void> {
	const tabGroups = api();
	if (!tabGroups) return;
	await tabGroups.update(id, props);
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
		for (const [groupId, tabIds] of join) await tabs.group({ tabIds, groupId });
	} catch (error) {
		console.error("Could not regroup the moved tabs", error);
	}
}
