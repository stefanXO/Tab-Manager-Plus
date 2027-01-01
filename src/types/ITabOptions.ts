import {ISavedSession} from "./ISavedSession";
import {Theme} from "../helpers/theme";
import type {TextSize, TextWeight} from "../helpers/textStyle";
import {WindowOrder} from "../helpers/windowOrder";
import type {BadgeCount} from "../helpers/badgeText";
import type {ListColumns} from "../helpers/listColumns";

export interface ITabOptions {
	animations: boolean,
	badge: boolean,
	badgeCount: BadgeCount,
	compact: boolean,
	theme: Theme,
	textSize: TextSize,
	textWeight: TextWeight,
	hideWindows: boolean,
	openInOwnTab: boolean,
	sessionsFeature: boolean,
	restoreAsleep: boolean,
	supportLinks: boolean,
	tabHeight: number,
	tabLimit: number,
	tabWidth: number,
	tabactions: boolean,
	tabCard: boolean,
	windowCard: boolean,
	hideOwnWindow: boolean,
	// every open window and tab, also Tab Manager Plus's own window (the debug export)
	openWindowCount: number,
	openTabCount: number,
	openInOwnWindow: boolean,
	sortOrder: WindowOrder,
	sortReverse: boolean,
	separateMinimized: boolean,
	listColumns: ListColumns,
	windowTitles: boolean,
	sessions: ISavedSession[],
	// the open windows and tabs, for the debug export's note
	windowCount: number,
	tabCount: number,
	// closes the options (the header options button's function); absent on the standalone options page (options.html), which has no tabs to go back to
	onBack?: () => void
}