import * as React from "react";
import * as browser from "webextension-polyfill";
import {ITabManagerState, ISavedSession} from "@types";
import {SessionEdit} from "./sessionEdit";
import type {TabDrag} from "./dragPayload";

// Settings that live in TabManager state and can be changed from the options screen
export type ISettings = Pick<ITabManagerState,
	"layout" | "animations" | "windowTitles" | "tabLimit" | "openInOwnTab" |
	"tabWidth" | "tabHeight" | "compact" | "theme" | "textSize" | "textWeight" | "tabactions" | "badge" | "badgeCount" |
	"hideWindows" | "sessionsFeature" | "filterTabs" | "supportLinks" | "tabCard" | "windowCard" | "hideOwnWindow" | "openInOwnWindow" |
	"sortOrder" | "sortReverse" | "separateMinimized" | "listColumns" | "listColumnWidth" | "blocksColumnWidth" | "bigBlocksColumnWidth">;

// What child views may ask the TabManager to do. Children get this through
// ManagerContext instead of a reference to the component instance, so they
// cannot reach into its state or call setState on it.
export interface ITabManagerActions {
	select(id : number) : void;
	selectTo(id : number, tabs : browser.Tabs.Tab[]) : void;
	// a plain click on an open tab: the keyboard cursor goes there (TabManager.select
	// does the same for a modifier or right-click), so Space can select it
	cursorTo(id : number) : void;
	deleteTab(id : number) : void;
	// collapse or expand a tab group in the browser (the popup shows it as the browser has it)
	toggleBrowserCollapse(groupId : number) : void;
	// a window's close button: the window closes, an Undo notice comes up
	closeWindow(id : number) : Promise<void>;
	// a tab drag starts: its drag data, the tabs it takes (./dragPayload.ts)
	drag(e : React.DragEvent<HTMLDivElement>, id : number) : string;
	// a tab group's drag starts (its label or header line): the drag data
	// (../dragPayload.ts GROUP_DRAG); `name` and `color` for the drag image
	dragGroup(e : React.DragEvent<HTMLDivElement>, group : { groupId : number, windowId : number, tabIds : number[] }, name : string, color : string) : string;
	// the group's options menu: "Move to new window"
	groupToNewWindow(groupId : number) : void;
	// "Delete group": closes every tab of the group (`known`: the ones the
	// popup shows), an Undo notice comes up
	closeGroup(groupId : number, known : number[]) : void;
	// dropped on an open tab / on an open window with no tab next to it;
	// `dragged`: what the drop event carries (null: none of this popup's tab
	// drags, or nothing readable)
	drop(id : number, before : boolean, dragged : TabDrag | null) : void;
	dropWindow(windowId : number, dragged : TabDrag | null) : void;
	dragFavicon(icon? : string) : string;
	// a drag ended, dropped or not
	dragEnd() : void;
	// a saved window card is being dragged (its id), or no longer (null)
	dragSession(id : string | null) : void;
	// whether dropping the dragged card before / after this saved window moves it
	sessionDropMoves(target : string, before : boolean) : boolean;
	// the dragged card dropped before / after this saved window: the new order is stored
	dropSession(target : string, before : boolean) : void;
	// A drag is over a saved tab (the one with this stored index; undefined: the
	// card, its end), before or after it: whether the drop is taken, which is when
	// the dragged saved tabs would move there or copies of the dragged open tabs
	// could go there, at least in part. When it is not (nothing would change, or
	// every dragged tab is left out: private and normal mixed, nothing to save),
	// the target shows the not-allowed cursor and no marker; a drag that ends
	// there says why. Asked on every dragover.
	savedDropOver(sessionId : string, index : number | undefined, before : boolean) : boolean;
	// The same over an open window (tabId undefined: no tab next to the pointer)
	// or one of its tabs, before or after it: saved tabs open there, open tabs move
	openDropOver(windowId : number, tabId : number | undefined, before : boolean) : boolean;
	// the dragged saved tabs dropped there: moved, in one write; dragged open
	// tabs: copied there, and they stay open
	dropSaved(sessionId : string, index : number | undefined, before : boolean, dragged : TabDrag | null) : void;
	hoverIcon(text : string) : void;
	openWindowOptions(windowId : number, autoName : string) : void;
	// the same screen on a saved window
	openSessionOptions(id : string, autoName : string) : void;
	// rename / recolour a saved window (written to storage at once)
	editSession(id : string, edit : SessionEdit) : Promise<void>;
	closeWindowOptions() : void;
	scrollTo(what : string, id : string) : void;
	setSetting<K extends keyof ISettings>(key : K, value : ISettings[K]) : void;
	setBottomText(text : string) : void;
	sessionSync() : Promise<void>;
	// add saved windows (a save, an import), listed first; every change to the
	// stored saved windows goes through the manager, one after the other.
	// Rejects when the browser refused the write.
	addSavedWindows(sessions : ISavedSession[]) : Promise<void>;
	// an import: the same, but saved windows whose tabs (addresses, in order)
	// one on screen already has are left out; resolves with how many
	importSavedWindows(sessions : ISavedSession[]) : Promise<number>;
	// delete a saved window, with an Undo countdown before it leaves storage
	deleteSession(session : ISavedSession) : void;
	// a right-click / modifier selection: the focus leaves the search box for
	// the window list (when the box has it), as on a left click
	leaveSearchBox() : void;
	// An error notice (red edge and tint, closes by itself after a while or
	// with its close button): for what the user asked and did not happen, a
	// refused write or a failure. The text says what, e.g. refusedText() in
	// ./notices.ts.
	showError(text : string) : void;
	// a neutral notice of the same kind, for what an action did (an import); `ms`:
	// how long it stays, when it is long to read (default: INFO_MS, ./notices.ts)
	showInfo(text : string, ms? : number) : void;
	// closes every notice and writes what an Undo notice still holds (an
	// import starts: nothing may be pending under it)
	closeNotices() : void;
	// browser state changed (windows/tabs/sessions): refetch and re-render
	reload() : void;
	// only in-place mutated state (selection, hiddenTabs) changed: re-render without refetch
	rerender() : void;
}

export const ManagerContext = React.createContext<ITabManagerActions>(null!);
