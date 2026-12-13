// The browser's tab groups (the tabGroups API: Chrome, Edge, Firefox 139 and
// newer). Where the browser has none, nothing is read and no tab is grouped.

export interface TabGroupInfo {
	id: number,
	title: string,
	// the name of one of the browser's nine colors
	color: string,
	collapsed: boolean
}

// What permissions.request / contains / remove take for the tab groups. In
// Chrome and Edge the permission is optional, asked for from a click in the
// options: as a required one it adds an install warning ("View and manage
// your tab groups"), and the browser disables an extension whose update adds
// a warning until the user accepts it.
export const GROUPS_PERMISSION = { permissions: ["tabGroups" as const] };

// Whether this browser's manifest lists tabGroups as an optional permission
// (Chrome, Edge): then the options have the "Show tab groups" switch. In
// Firefox, which shows no question for it, it comes with the install.
export function groupsOptional() : boolean {
	const g = globalThis as unknown as { chrome? : { runtime? : { getManifest? : () => { optional_permissions? : string[] } } } };
	try {
		return !!g.chrome?.runtime?.getManifest?.().optional_permissions?.includes("tabGroups");
	} catch {
		return false;
	}
}

// a tab in no group has this groupId (chrome.tabGroups.TAB_GROUP_ID_NONE)
export const NO_GROUP = -1;

// the browser's group colors, as its own tab strip draws them
export const GROUP_COLORS : Record<string, string> = {
	grey: "#5f6368",
	blue: "#1a73e8",
	red: "#d93025",
	yellow: "#f9ab00",
	green: "#188038",
	pink: "#d01884",
	purple: "#9334e6",
	cyan: "#007b83",
	orange: "#fa903e"
};

export function groupColor(name : string | undefined) : string {
	return GROUP_COLORS[name || ""] || GROUP_COLORS.grey;
}

// a group the user never named has an empty title
export function groupLabel(group : Pick<TabGroupInfo, "title">) : string {
	return group.title ? group.title : "Unnamed group";
}

// The group a tab is in, or undefined (no group, or a group the browser did
// not report: it may have closed since the tabs were read).
export function groupOf(
	tab : { groupId? : number },
	groups : Map<number, TabGroupInfo> | undefined
) : TabGroupInfo | undefined {
	if (!groups || tab.groupId === undefined || tab.groupId === NO_GROUP) return undefined;
	return groups.get(tab.groupId);
}

interface GroupsApi {
	query(info : object) : Promise<TabGroupInfo[]>,
	update(id : number, props : { title? : string, color? : string, collapsed? : boolean }) : Promise<unknown>,
	onCreated? : GroupEvent,
	onUpdated? : GroupEvent,
	onRemoved? : GroupEvent
}
export interface GroupEvent {
	addListener(fn : () => void) : void,
	removeListener(fn : () => void) : void
}

// undefined where the browser has no tab groups
export function tabGroupsApi() : GroupsApi | undefined {
	return extension()?.tabGroups;
}

interface TabsApi {
	group(info : { tabIds : number[], groupId? : number, createProperties? : { windowId : number } }) : Promise<number>,
	ungroup(tabIds : number[]) : Promise<void>,
	query(info : { windowId? : number, groupId? : number }) : Promise<{ id? : number, index : number, groupId? : number }[]>
}
interface Extension {
	tabGroups? : GroupsApi,
	tabs? : Partial<TabsApi>
}
// The browser's extension API. Firefox's own `browser` first (promises all
// through), else Chrome's and Edge's `chrome` (promises too in manifest 3).
function extension() : Extension | undefined {
	const g = globalThis as unknown as { chrome? : Extension, browser? : Extension };
	return g.browser?.tabGroups ? g.browser : g.chrome;
}

// whether the browser has tab groups and lets this extension read them (in
// Chrome and Edge only once the user allowed it in the options)
export function groupsSupported() : boolean {
	return !!extension()?.tabGroups;
}

// A group's name, color or collapsed state changed from here
export async function updateTabGroup(id : number, props : { title? : string, color? : string, collapsed? : boolean }) : Promise<void> {
	await tabGroupsApi()?.update(id, props);
}
// Takes the tabs out of their groups (the tabs stay)
export async function ungroupTabs(tabIds : number[]) : Promise<void> {
	if (tabIds.length) await extension()?.tabs?.ungroup?.(tabIds);
}
// Takes every tab of the group `groupId` out of it. The browser is asked which
// tabs the group holds now: the list may be a moment behind (a tab added to
// the group a click ago would stay in it). `known`: the tabs the list shows
// in the group, used when the browser cannot be asked.
export async function ungroupGroup(groupId : number, known : number[]) : Promise<void> {
	let ids = known;
	try {
		const there = await extension()?.tabs?.query?.({ groupId });
		if (there) ids = there.map((t) => t.id).filter((id) : id is number => typeof id === "number");
	} catch (e) {
		console.error("could not read the group's tabs", e);
	}
	await ungroupTabs(ids);
}
// What tabs.group is asked: the tabs into the group `groupId`, or, without
// one, into a new group in the window `windowId`. The window is always named
// for a new group: without it the browser makes the group in the window that
// has the focus and moves the tabs there, out of their own window.
export function groupRequest(tabIds : number[], groupId : number | undefined, windowId : number | undefined) : { tabIds : number[], groupId? : number, createProperties? : { windowId : number } } {
	if (groupId !== undefined) return { tabIds, groupId };
	return windowId === undefined ? { tabIds } : { tabIds, createProperties: { windowId } };
}
// The tabs into the group `groupId`, or into a new group in their window
// `windowId` (the tabs must be in one window); resolves with the group's id
export async function groupTabs(tabIds : number[], groupId? : number, windowId? : number) : Promise<number | undefined> {
	if (!tabIds.length) return undefined;
	return extension()?.tabs?.group?.(groupRequest(tabIds, groupId, windowId));
}

// the browser's color names, in the order the color dot steps through them
export const COLOR_ORDER = ["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"];
export function nextColor(color : string) : string {
	const at = COLOR_ORDER.indexOf(color);
	return COLOR_ORDER[(at + 1) % COLOR_ORDER.length];
}

// A group as a saved window keeps it. The id is the browser's, from when the
// window was saved: only to tell which saved tabs were in it.
export type SavedTabGroup = TabGroupInfo;

// the groups the tabs are in, for a saved window; none when no tab is grouped
export function savedGroupsOf(tabs : readonly { groupId? : number }[], groups : Map<number, TabGroupInfo> | undefined) : SavedTabGroup[] {
	const out = new Map<number, SavedTabGroup>();
	for (const tab of tabs) {
		const g = groupOf(tab, groups);
		if (g && !out.has(g.id)) out.set(g.id, { id: g.id, title: g.title, color: g.color, collapsed: g.collapsed });
	}
	return [...out.values()];
}

// What to group again after a saved window was restored: for each saved
// group, the positions (in the saved tabs) of the tabs that were in it. A
// group of one tab is kept, as the browser keeps it.
export function groupsToRestore(tabs : readonly { groupId? : number }[], saved : readonly SavedTabGroup[] | undefined) : { group : SavedTabGroup, positions : number[] }[] {
	if (!saved || !saved.length) return [];
	const out : { group : SavedTabGroup, positions : number[] }[] = [];
	for (const group of saved) {
		const positions : number[] = [];
		tabs.forEach((tab, i) => { if (tab.groupId === group.id) positions.push(i); });
		if (positions.length) out.push({ group, positions });
	}
	return out;
}

// What to change after tabs were dropped in a window. `order`: the window's
// tabs, left to right, as they are now; `moved`: the tabs that were dropped.
// A dropped tab with a neighbour on each side (not dropped themselves) that are
// in one group joins that group; any other lands outside every group.
export function afterDrop(order : readonly { id : number, groupId? : number }[], moved : ReadonlySet<number>) : { join : Map<number, number[]>, leave : number[] } {
	const join = new Map<number, number[]>();
	const leave : number[] = [];
	for (const tab of order) {
		if (!moved.has(tab.id)) continue;
		const at = order.indexOf(tab);
		const before = [...order.slice(0, at)].reverse().find((t) => !moved.has(t.id));
		const after = order.slice(at + 1).find((t) => !moved.has(t.id));
		const target = before && after && before.groupId !== undefined && before.groupId !== NO_GROUP && before.groupId === after.groupId ? before.groupId : NO_GROUP;
		const now = tab.groupId === undefined ? NO_GROUP : tab.groupId;
		if (target === now) continue;
		if (target === NO_GROUP) leave.push(tab.id);
		else join.set(target, [...(join.get(target) ?? []), tab.id]);
	}
	return { join, leave };
}

// After tabs were dropped or opened in the window `windowId`: the tabs `moved`
// join the group they landed in the middle of or come out of the one they were
// in (afterDrop). Does nothing where the browser gives no tab groups.
export async function regroupDropped(windowId : number, moved : ReadonlySet<number>) : Promise<void> {
	const tabs = extension()?.tabs;
	if (!groupsSupported() || !tabs?.query || moved.size === 0) return;
	const there = await tabs.query({ windowId });
	const order = there.filter((t) => typeof t.id === "number").sort((a, b) => a.index - b.index).map((t) => ({ id: t.id as number, groupId: t.groupId }));
	const {join, leave} = afterDrop(order, moved);
	await ungroupTabs(leave);
	for (const [groupId, ids] of join) await groupTabs(ids, groupId);
}

// the events after which the groups are read again (none without tab groups)
export function groupEvents() : GroupEvent[] {
	const api = tabGroupsApi();
	return api ? [api.onCreated, api.onUpdated, api.onRemoved].filter((e) : e is GroupEvent => !!e) : [];
}

// every group in every window, by id; empty where there are none or the
// permission is missing
export async function loadTabGroups() : Promise<Map<number, TabGroupInfo>> {
	const api = tabGroupsApi();
	const map = new Map<number, TabGroupInfo>();
	if (!api) return map;
	try {
		for (const g of await api.query({})) map.set(g.id, { id: g.id, title: g.title || "", color: g.color, collapsed: !!g.collapsed });
	} catch (e) {
		console.error("could not read the tab groups", e);
	}
	return map;
}
