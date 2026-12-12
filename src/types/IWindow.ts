import {Layout} from "../helpers/settings";
import {SearchQuery} from "../popup/search";
import * as browser from "webextension-polyfill";
import type {TabGroupInfo} from "../helpers/tabGroups";

export interface IWindow {
	window?: browser.Windows.Window,
	windowTitles: boolean,
	// the name and color the user gave the window ("" and "default": none),
	// from the manager, which follows storage (popup/liveStorage.ts)
	name?: string,
	color?: string,
	// compact mode: the automatic name ends in "+ 3" instead of "& 3 more"
	compact?: boolean,
	tabs: browser.Tabs.Tab[],
	// the browser's tab groups, by group id (none in Firefox)
	tabGroups?: Map<number, TabGroupInfo>,
	// the groups collapsed in the list: their tabs are hidden under the header
	collapsedGroups?: Set<number>,
	searchActive: boolean,
	// the search, for the matched parts of a title (bold in List view)
	query?: SearchQuery | null,
	layout: Layout,
	tabactions: boolean,
	sessionsFeature?: boolean,
	hiddenTabs: Set<number>,
	selection: Set<number>,
	// the tab the arrow keys are on, or 0
	keyCursor?: number,
	filterTabs: boolean,
	lastOpenWindow: number,
	incognito: boolean,
	draggable: boolean,
	// position in the list, staggers the entrance animation
	order?: number,
	lastActive?: number
}