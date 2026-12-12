// The browser's tab groups (the tabGroups API: Chrome, Edge, Firefox 139 and
// newer). Where the browser has none, nothing is read and no tab is grouped.

export interface TabGroupInfo {
	id: number,
	title: string,
	// the name of one of the browser's nine colors
	color: string,
	collapsed: boolean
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
	onCreated? : Event,
	onUpdated? : Event,
	onRemoved? : Event
}
interface Event {
	addListener(fn : () => void) : void,
	removeListener(fn : () => void) : void
}

// undefined where the browser has no tab groups
export function tabGroupsApi() : GroupsApi | undefined {
	const g = globalThis as unknown as { chrome? : { tabGroups? : GroupsApi }, browser? : { tabGroups? : GroupsApi } };
	return g.chrome?.tabGroups ?? g.browser?.tabGroups;
}

// the events after which the groups are read again (none without tab groups)
export function groupEvents() : Event[] {
	const api = tabGroupsApi();
	return api ? [api.onCreated, api.onUpdated, api.onRemoved].filter((e) : e is Event => !!e) : [];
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
