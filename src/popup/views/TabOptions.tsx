"use strict";

import * as React from "react";
import * as browser from 'webextension-polyfill';
import { ICommand, ISavedSession, ITabOptions, ITabOptionsState } from "@types";
import {ManagerContext, ITabManagerActions, ISettings} from "../context";
import {getLocalStorageMap} from "@helpers/storage";
import type {BadgeCount} from "@helpers/badgeText";
import type {ListColumns} from "@helpers/listColumns";
import {currentShowMonitors, saveSetting, Settings, SETTING_DEFAULTS} from "@helpers/settings";
import {buildEverythingExport} from "../debugExport";
import {buildSessionsFile, everythingFileName, sessionsFileName, settingsFileName} from "../sessionsFile";
import {buildSettingsFile, planSettingsImport, settingsSummary, settingsWorked} from "../settingsFile";
import {importNoticeKind, importSummary, planImport} from "../importCount";
import {debugExportNote, sessionsExportNote, settingsExportNote} from "../exportNotes";
import {ERROR_MS, refusedText} from "../notices";
import {optionWrites} from "../optionWrites";
import {switchShowMonitors} from "@helpers/monitors";
import {GROUPS_PERMISSION, groupsOptional} from "@helpers/tabGroups";
import {sizePopup, popupScreen} from "@helpers/popup_size";
import {restoreDisplays} from "../restoreDisplays";
import {getShortcuts} from "@helpers/shortcuts";
import {applyTheme, Theme} from "@helpers/theme";
import type {TextSize, TextWeight} from "@helpers/textStyle";
import type {IconName} from "@icons/types";
import {openMode, openModeSettings} from "@helpers/popout";
import type {OpenMode} from "@helpers/popout";
import * as S from "@strings";
import {ActionOption, ChoiceOption, NumberOption, OptionsBox, OptionsRow, SelectOption, SwitchOption} from "./options";
import {WINDOW_ORDERS, WINDOW_ORDER_LABELS, WINDOW_ORDER_DIRECTIONS, WindowOrder} from "@helpers/windowOrder";
import {Description, OptionIcon, OptionTitle} from "./options/shared";

// Firefox cannot open about:addons (nor chrome:// pages) from an extension.
// Its shortcut settings open through commands.openShortcutSettings() (Firefox
// 137+); without it the options screen shows the steps instead of a link.
const CAN_OPEN_SHORTCUTS = IS_FIREFOX && typeof browser.commands?.openShortcutSettings === "function";

// Each option's help text, shown in the header's second line while the
// pointer is anywhere over the option or its control has focus.
const HELP = {
	tabLimit: "Limit the number of tabs per window. Will move new tabs into a new window instead. 0 to turn off",
	tabWidth: "Change the width of this window. 800 by default.",
	tabHeight: "Change the height of this window. 600 by default.",
	theme: "Light or dark colors, or follow your system's setting. Default : system",
	textSize: "How large the text in Tab Manager Plus is: tab titles, window names, search and these options. Icons and tiles keep their size. Default : Normal",
	textWeight: "Shows the text in bold letters, which are easier to read on some screens. Default : Normal",
	compact: "Compact mode is a more compressed layout. Default : off",
	animations: "Enables/disables animations. Default : on",
	windowTitles: "Enables/disables window titles. Default : on",
	tabCard: "Shows a card with a tab's title, address and details while the mouse is over it. Default : on",
	windowCard: "Shows a card with a window's tabs, sites and place on the screen while the mouse is over it. Default : on",
	hideOwnWindow: "Leaves a window out of the list when Tab Manager Plus is the only tab in it. Default : on",
	listColumns: "How many columns the List view has. Auto fits as many as there is room for, One column keeps a single one. Default : Auto",
	sortOrder: "The order the open windows are listed in. Only Last active moves a window when you switch to it. Default : Last active",
	sortReverse: "Lists the open windows in the chosen order's other direction. Default : off",
	separateMinimized: "Lists minimized windows after the others, under their own heading. Default : on",
	supportLinks: "Shows the Donate and Rate buttons at the top of the popup. Default : on",
	sessions: "Allows you to save/restore windows into sessions. ( Tab History will be lost ) Default : on",
	exportSessions: "Allows you to export your saved windows to an external sessions file",
	importSessions: "Allows you to restore your saved windows from an external sessions file",
	exportSettings: "Allows you to export your Tab Manager Plus settings to an external settings file. Saved windows, window names and colors are not part of it",
	importSettings: "Allows you to restore your settings from an external settings file",
	badge: "Shows the number of open tabs on the Tab Manager icon. Default : on",
	badgeCount: "What the number on the icon counts: all your tabs, the tabs of each window on its own icon, or your windows. Default : All tabs",
	openInOwnTab: "What a click on the Tab Manager Plus icon opens: the popup, its own tab, or the pop-out window. Default : popup",
	hide: "Automatically minimizes inactive browser windows. Default : off",
	tabGroups: "Lists your browser's tab groups with their name and color, and lets you change them. Default : off",
	monitors: "Lets the window card's map show every monitor, not just the one this popup is on. Recommended : on",
	popupSize: "The size of the popup, from 450x200 up to 800x600 (a browser limit). Default : 800x600",
	incognito: IS_FIREFOX
		? "How to allow Tab Manager Plus in private windows, to see your private tabs too"
		: "Opens the browser's extension settings, where you can allow Tab Manager Plus in incognito windows",
	shortcuts: IS_FIREFOX && !CAN_OPEN_SHORTCUTS
		? "Lists the keys set now, and how to change or turn off the key that opens Tab Manager Plus"
		: "Lists the keys set now. The link opens the browser's shortcut settings, to change or turn off the key that opens Tab Manager Plus",
	back: "Closes the options and goes back to your tabs",
	changelog: "Opens the list of changes of every release in a new tab",
	documentation: "Opens a short guide with examples in a new tab: search, keys, windows and saved windows",
	debugExport: "Saves a JSON file with your windows and tabs (titles, urls, times) and the current settings, for reporting a bug or a bad automatic window name",
	tabActions: "Adds 'Open a new tab' and 'Close this window' option to each window. Default : on",
} as const;
type HelpKey = keyof typeof HELP;

// The settings the options screen changes through store(); the on/off ones
// through toggle().
type SwitchSetting = "animations" | "windowTitles" | "supportLinks" | "compact" | "tabactions" | "badge" | "openInOwnTab" | "sessionsFeature" | "hideWindows" | "tabCard" | "windowCard" | "hideOwnWindow" | "openInOwnWindow" | "sortReverse" | "separateMinimized";
type OptionSetting = SwitchSetting | "theme" | "textSize" | "textWeight" | "sortOrder" | "badgeCount" | "listColumns" | "tabLimit" | "tabWidth" | "tabHeight";

// each choice's icon: the system theme, a sun, a moon (the last two are
// optional in an icon family: without them the choice is just its label)
const OPEN_CHOICES : readonly { value : OpenMode, label : string }[] = [
	{ value: "popup", label: "Popup" },
	{ value: "tab", label: "Own tab" },
	{ value: "window", label: "Pop-out window" }
];
const BADGE_COUNT_CHOICES : readonly { value : BadgeCount, label : string }[] = [
	{ value: "tabs", label: "All tabs" },
	{ value: "window", label: "Per window" },
	{ value: "windows", label: "Windows" }
];
const LIST_COLUMNS_CHOICES : readonly { value : ListColumns, label : string }[] = [
	{ value: "auto", label: "Auto" },
	{ value: "one", label: "One column" }
];
const WINDOW_ORDER_CHOICES : readonly { value : WindowOrder, label : string }[] = WINDOW_ORDERS.map((value) => ({ value, label: WINDOW_ORDER_LABELS[value] }));
const THEME_CHOICES : readonly { value : Theme, label : string, icon : IconName }[] = [
	{ value: "system", label: "System", icon: "theme" },
	{ value: "light", label: "Light", icon: "theme-light" },
	{ value: "dark", label: "Dark", icon: "theme-dark" }
];

const TEXT_SIZE_CHOICES : readonly { value : TextSize, label : string }[] = [
	{ value: "x-small", label: "Very small" },
	{ value: "small", label: "Small" },
	{ value: "normal", label: "Normal" },
	{ value: "large", label: "Large" },
	{ value: "x-large", label: "Very large" }
];
const TEXT_WEIGHT_CHOICES : readonly { value : TextWeight, label : string }[] = [
	{ value: "normal", label: "Normal" },
	{ value: "bold", label: "Bold" }
];

export class TabOptions extends React.Component<ITabOptions, ITabOptionsState> {
	static contextType = ManagerContext;
	declare context : ITabManagerActions;

	constructor(props : ITabOptions) {
		super(props);
		this.state = {};

	}
	async componentDidMount() {
		// the keys change in the browser's shortcut settings: read them again
		// when the user comes back from there
		window.addEventListener("focus", this.loadShortcuts);
		this.loadShortcuts();
		// the private windows setting is changed in the browser's own page: show where it stands
		window.addEventListener("focus", this.checkIncognito);
		this.checkIncognito();
		// "Show tab groups": only where the browser asks for the permission
		if (groupsOptional()) {
			this.setState({ groupsOptional: true });
			browser.permissions.onAdded?.addListener(this.checkGroupAccess);
			browser.permissions.onRemoved?.addListener(this.checkGroupAccess);
			this.checkGroupAccess();
		}
		if (!IS_FIREFOX) {
			// "Show all monitors": a setting of its own next to the system.display
			// permission (required since 7.1.0; older installs could lack it)
			browser.permissions.onAdded?.addListener(this.checkMonitorAccess);
			browser.permissions.onRemoved?.addListener(this.checkMonitorAccess);
			await this.checkMonitorAccess();
		}
	}
	componentWillUnmount() {
		this.unmounted = true;
		clearTimeout(this.debugCopiedTimer);
		window.removeEventListener("focus", this.loadShortcuts);
		window.removeEventListener("focus", this.checkIncognito);
		browser.permissions.onAdded?.removeListener(this.checkGroupAccess);
		browser.permissions.onRemoved?.removeListener(this.checkGroupAccess);
		if (!IS_FIREFOX) {
			browser.permissions.onAdded?.removeListener(this.checkMonitorAccess);
			browser.permissions.onRemoved?.removeListener(this.checkMonitorAccess);
		}
	}
	// Reads the setting + permission, applying the unset -> on rule. Only the
	// latest call sets the state: a permission event racing a click must not
	// show what was stored before the click's own save.
	private monitorCheck = 0;
	checkMonitorAccess = async () => {
		const run = ++this.monitorCheck;
		const { setting, enabled } = await currentShowMonitors();
		if (run !== this.monitorCheck) return;
		if (enabled !== this.state.monitorAccess || setting !== this.state.showMonitors) this.setState({ monitorAccess: enabled, showMonitors: setting });
	}
	// "Show tab groups" is the permission itself: on while it is granted
	checkGroupAccess = async () => {
		const groupAccess = await browser.permissions.contains(GROUPS_PERMISSION).catch(() => false);
		if (this.unmounted) return;
		if (groupAccess !== this.state.groupAccess) this.setState({ groupAccess });
	}
	toggleGroups = async () => {
		try {
			if (this.state.groupAccess) await browser.permissions.remove(GROUPS_PERMISSION);
			else await browser.permissions.request(GROUPS_PERMISSION);
		} catch (err) {
			console.error(err);
			this.context.showError(refusedText("change the tab groups permission", err));
		}
		await this.checkGroupAccess();
		this.showHelp("tabGroups");
	}
	// "Allow in private windows / incognito": undefined while unknown or unreadable
	private unmounted = false;
	checkIncognito = async () => {
		if (!browser.extension?.isAllowedIncognitoAccess) return;
		let incognitoAllowed : boolean | undefined;
		try {
			incognitoAllowed = await browser.extension.isAllowedIncognitoAccess().catch(() => undefined);
		} catch {
			incognitoAllowed = undefined;
		}
		if (this.unmounted) return;
		if (incognitoAllowed !== this.state.incognitoAllowed) this.setState({ incognitoAllowed });
	}
	loadShortcuts = async () => {
		const shortcuts = await getShortcuts();
		this.setState({ shortcuts });
	}
	// Each command with its current key, or "Not set"
	shortcutList() {
		const shortcuts = this.state.shortcuts;
		if (!shortcuts?.length) return null;
		return (
			<ul className="shortcut-list">
				{shortcuts.map((s) => (
					<li key={s.name}>
						<span className="shortcut-label">{s.label}</span>
						{s.shortcut ? <kbd>{s.shortcut}</kbd> : <span className="shortcut-unset">Not set</span>}
					</li>
				))}
			</ul>
		);
	}
	// The help text for a whole option section. TabManager's delegated
	// mouseover reads data-hover from the closest element that has one (a
	// leading newline = no header title, the text on the second line), so the
	// text holds for every element inside the section; without it every
	// mouseover on the section's children cleared the header. Focus inside the
	// section shows the same text for keyboard users.
	help(key : HelpKey) {
		return {
			"data-hover": "\n" + HELP[key],
			"data-hover-hold": "",
			onFocus: () => this.context.setBottomText(HELP[key])
		};
	}
	logo() {
		return (
			<div className="logo-options" key="logo">
				<div className="logo-box">
					<img src="images/browsers.svg" style={{maxWidth: "3rem"}} alt="Tab Manager Plus"/>
					<h2 key="title">Tab Manager Plus {window.extensionVersion}</h2>
				</div>
			</div>
		);
	}

	optionsSection() {
		const p = this.props;
		const importBlocked = this.importBlocked();
		return (
			<div className="toggle-options" key="options">
				<OptionsBox title="Tab options">
					<NumberOption
						id="enable_tabLimit"
						help={this.help("tabLimit")}
						icon="tab-limit"
						label="Limit Tabs Per Window"
						value={p.tabLimit}
						onChange={this.changeTabLimit}
						min="0"
						description="Once you reach this number of tabs, Tab Manager will move new tabs to a new window instead. No more windows with 60 tabs open!"
						notes={["By default: 0 ( disabled )", "Suggested value: 15"]}
					/>
				</OptionsBox>
				<OptionsBox title="Popup size" help={this.help("popupSize")}>
					<div className="option-description">
						You can resize the popup here, from 450x200 up to a maximum size of 800x600. This limitation is a browser limitation, and we cannot display a bigger popup due to
						this. If you want to have a better overview, instead you can right click on the Tab Manager Plus icon, and `open in own tab`. This will open the Tab
						Manager in a new tab. `Pop out to a window` (in the same menu, or the pop-out button at the top of the popup) opens it in a small window of its own, which you
						can resize and keep next to your browser. The first time it opens at the size set here; after that it remembers its own size and place.
					</div>
					<OptionsRow>
						{/* height first: a width change resizes the popup, which keeps its right edge under the toolbar icon, so the width field on the right stays under the mouse */}
						<NumberOption
							id="enable_tabHeight"
							help={this.help("tabHeight")}
							icon="popup-height"
							label="Popup Height"
							value={p.tabHeight}
							onChange={this.changeTabHeight}
							min="200" max="600" step="25"
							labelFirst
						/>
						<NumberOption
							id="enable_tabWidth"
							help={this.help("tabWidth")}
							icon="popup-width"
							label="Popup Width"
							value={p.tabWidth}
							onChange={this.changeTabWidth}
							min="450" max="800" step="25"
							labelFirst
						/>
					</OptionsRow>
				</OptionsBox>
				<OptionsBox title="Window style">
					<ChoiceOption
						id="theme_mode"
						help={this.help("theme")}
						icon="theme"
						label="Theme"
						value={p.theme}
						choices={THEME_CHOICES}
						onChange={this.changeTheme}
						description="Light or dark colors. System follows the dark mode of your operating system (or browser), and switches along with it. "
						notes={["By default: system"]}
					/>
					<SelectOption
						id="text_size"
						help={this.help("textSize")}
						icon="text-size"
						label="Text size"
						value={p.textSize}
						choices={TEXT_SIZE_CHOICES}
						onChange={this.changeTextSize}
						description="Makes the text smaller or larger: tab titles, window names, the search box and these options. Icons and tiles keep their size. "
						notes={["By default: normal"]}
					/>
					<ChoiceOption
						id="text_weight"
						help={this.help("textWeight")}
						icon="text-weight"
						label="Text weight"
						value={p.textWeight}
						choices={TEXT_WEIGHT_CHOICES}
						onChange={this.changeTextWeight}
						description="Bold shows all text in heavier letters, which can be easier to read. "
						notes={["By default: normal"]}
					/>
					<SwitchOption
						id="compact_mode"
						help={this.help("compact")}
						icon="compact"
						label="Compact mode"
						checked={p.compact}
						onChange={() => this.toggle("compact", "compact")}
						description="Saves a little bit of space around the icons. Makes it less beautiful, but more space efficient. "
						notes={["By default: disabled"]}
					/>
					<ChoiceOption
						id="list_columns"
						help={this.help("listColumns")}
						label="List columns"
						value={p.listColumns}
						choices={LIST_COLUMNS_CHOICES}
						onChange={this.changeListColumns}
						description="How many columns the List view has. Auto shows as many columns as there is room for. One column always shows a single column, however wide the window is. In the List view you can also drag the right edge of the first column to make the columns wider or narrower, and the same works for the cards in Block and Big Block. A double click on that edge brings the usual width back."
						notes={["By default: Auto"]}
					/>
					<SwitchOption
						id="enable_animations"
						help={this.help("animations")}
						icon="animations"
						label="Animations"
						checked={p.animations}
						onChange={() => this.toggle("animations", "animations")}
						description="Disables/enables animations and transitions in the popup. "
						notes={["By default: enabled"]}
					/>
					<SwitchOption
						id="enable_windowTitles"
						help={this.help("windowTitles")}
						icon="window-titles"
						label="Window titles"
						checked={p.windowTitles}
						onChange={() => this.toggle("windowTitles", "windowTitles")}
						description="Disables/enables window titles. "
						notes={["By default: enabled"]}
					/>
					<SwitchOption
						id="enable_tabCard"
						help={this.help("tabCard")}
						icon="tab-card"
						label="Tab info on hover"
						checked={p.tabCard}
						onChange={() => this.toggle("tabCard", "tabCard")}
						description="Shows a card with the tab's title, address and details while the mouse is over a tab. With this off, the title and address still show at the top of the popup."
						notes={["By default: enabled"]}
					/>
					<SwitchOption
						id="enable_windowCard"
						help={this.help("windowCard")}
						icon="window-card"
						label="Window info on hover"
						checked={p.windowCard}
						onChange={() => this.toggle("windowCard", "windowCard")}
						description="Shows a card with the window's tabs, sites and its place on the screen while the mouse is over a window. Turn it off when it gets in the way of the tabs."
						notes={["By default: enabled"]}
					/>
					<SwitchOption
						id="enable_supportLinks"
						help={this.help("supportLinks")}
						icon="support-links"
						label="Donate and Rate buttons"
						checked={p.supportLinks}
						onChange={() => this.toggle("supportLinks", "supportLinks")}
						description="Shows the Donate and Rate buttons next to the options button at the top of the popup. "
						notes={["By default: enabled"]}
					/>
				</OptionsBox>
				<OptionsBox title="Session Management">
					<SwitchOption
						id="session_mode"
						help={this.help("sessions")}
						icon="sessions"
						label="Save Windows for Later"
						checked={p.sessionsFeature}
						onChange={this.toggleSessions}
						description="Allows you to save windows as sessions ( saved windows ). You can restore these saved windows later on. The restored windows won't have the history restored."
						notes={["By default: enabled"]}
					/>
					{p.sessionsFeature && <OptionsRow>
						<ActionOption
							id="session_export"
							help={this.help("exportSessions")}
							icon="export-sessions"
							label="Export Sessions"
							description="Allows you to save your saved windows to an external sessions file."
							notes={[sessionsExportNote(p.sessions)]}
						>
							<button type="button" onClick={this.exportSessions} id="session_export" name="session_export"
							        disabled={!p.sessions?.length}>
								Export Sessions
							</button>
						</ActionOption>
						<ActionOption
							id="session_import"
							help={this.help("importSessions")}
							icon="import-sessions"
							label="Import Sessions"
							description="Allows you to restore saved windows from a sessions file (or from a debug file, which holds them too). The restored windows will be added to your current saved windows."
							notes={[
								...(importBlocked ? ["Due to a Firefox bug session import does not work in the popup. Please use the options screen or open Tab Manager Plus in its own tab"] : []),
							]}
						>
							<input
								type="file"
								accept="application/json"
								onChange={this.importSessions}
								disabled={importBlocked}
								id="session_import"
								name="session_import"
								placeholder="Import/Restore Sessions"
							/>
						</ActionOption>
					</OptionsRow>}
				</OptionsBox>
				<OptionsBox title="Settings backup">
					<OptionsRow>
						<ActionOption
							id="settings_export"
							help={this.help("exportSettings")}
							icon="export-settings"
							label="Export Settings"
							description="Allows you to save your settings to an external settings file, to keep them or to use them in another browser."
							notes={[settingsExportNote(Object.keys(SETTING_DEFAULTS).length)]}
						>
							<button type="button" onClick={this.exportSettings} id="settings_export" name="settings_export">
								Export Settings
							</button>
						</ActionOption>
						<ActionOption
							id="settings_import"
							help={this.help("importSettings")}
							icon="import-settings"
							label="Import Settings"
							description="Allows you to restore your settings from a settings file (or from a debug file, which holds them too). Settings that are not valid are skipped."
							notes={[
								...(importBlocked ? ["Due to a Firefox bug settings import does not work in the popup. Please use the options screen or open Tab Manager Plus in its own tab"] : []),
							]}
						>
							<input
								type="file"
								accept="application/json"
								onChange={this.importSettings}
								disabled={importBlocked}
								id="settings_import"
								name="settings_import"
								placeholder="Import Settings"
							/>
						</ActionOption>
					</OptionsRow>
				</OptionsBox>
				<OptionsBox title="Popup icon">
					<SwitchOption
						id="badge_mode"
						help={this.help("badge")}
						icon="badge"
						label="Count Tabs"
						checked={p.badge}
						onChange={this.toggleBadge}
						description="Shows you the number of open tabs over the Tab Manager icon in the top right of your browser."
						notes={["By default: enabled"]}
					/>
					<ChoiceOption
						id="badge_count"
						help={this.help("badgeCount")}
						label="The icon counts"
						value={p.badgeCount}
						choices={BADGE_COUNT_CHOICES}
						onChange={this.changeBadgeCount}
						description="What the number on the icon counts: all your open tabs, the tabs of each window (every window's icon shows its own number, also with two windows side by side), or your open windows. Hovering over the icon shows the exact numbers."
						notes={["By default: All tabs"]}
					/>
					<ChoiceOption
						id="openinowntab_mode"
						help={this.help("openInOwnTab")}
						icon="own-tab"
						label="The icon opens"
						value={openMode(p.openInOwnTab, p.openInOwnWindow)}
						choices={OPEN_CHOICES}
						onChange={this.changeOpenMode}
						description="What a click on the Tab Manager Plus icon opens: the popup, Tab Manager Plus in its own tab, or the pop-out window: a small window of its own that stays open next to your browser. While the pop-out window is open somewhere, a click on the icon brings it to the front; with Own tab chosen, a click switches between that tab and the tab you came from."
						notes={["By default: popup"]}
					/>
				</OptionsBox>
				<OptionsBox title="Window settings">
					<SelectOption
						id="sort_order"
						help={this.help("sortOrder")}
						icon="sort"
						label="Window order"
						value={p.sortOrder}
						choices={WINDOW_ORDER_CHOICES}
						onChange={this.changeSortOrder}
						description={"The order the open windows are listed in. \"Last active\" moves the window you used last to the front; every other order keeps the windows where they are while you switch between them. Listed " + WINDOW_ORDER_DIRECTIONS[p.sortOrder][p.sortReverse ? 1 : 0] + " now. The same setting as the Window order button at the top of the list of tabs."}
						notes={["By default: Last active"]}
					/>
					<SwitchOption
						id="sort_reverse"
						help={this.help("sortReverse")}
						label="Reverse the window order"
						checked={p.sortReverse}
						onChange={() => this.toggle("sortReverse", "sortReverse")}
						description={"Lists the windows " + WINDOW_ORDER_DIRECTIONS[p.sortOrder][1] + " instead of " + WINDOW_ORDER_DIRECTIONS[p.sortOrder][0] + "."}
						notes={["By default: disabled"]}
					/>
					<SwitchOption
						id="separate_minimized"
						help={this.help("separateMinimized")}
						label="Separate minimized windows"
						checked={p.separateMinimized}
						onChange={() => this.toggle("separateMinimized", "separateMinimized")}
						description={"Minimized windows are listed after all the others, under the heading \"Minimized windows\". Turned off, they stay in their place in the window order."}
						notes={["By default: enabled"]}
					/>
					{this.state.groupsOptional && (
						<SwitchOption
							id="tab_groups"
							help={this.help("tabGroups")}
							label="Show tab groups"
							checked={!!this.state.groupAccess}
							onChange={this.toggleGroups}
							description={"The list then shows your tab groups, with their name and color. You can change them from the popup. The browser asks you to allow \"View and manage your tab groups\"."}
							notes={["By default: disabled"]}
						/>
					)}
					<SwitchOption
						id="hide_own_window"
						help={this.help("hideOwnWindow")}
						icon="hide-own-window"
						label="Hide Tab Manager Plus's own window"
						checked={p.hideOwnWindow}
						onChange={async () => {
							await this.toggle("hideOwnWindow", "hideOwnWindow");
							// the toolbar badge counts with the list
							browser.runtime.sendMessage<ICommand>({command: S.update_tab_count});
						}}
						description="A window whose only tab is Tab Manager Plus (the pop-out window, or its own tab alone in a window) is left out of the list and of the tab count."
						notes={["By default: enabled"]}
					/>
					{/* Firefox has no system.display: it keeps one window active on all monitors together */}
					<SwitchOption
						id="auto_hide"
						help={this.help("hide")}
						icon="minimize-inactive"
						label="Minimize inactive windows"
						checked={p.hideWindows}
						onChange={this.toggleHide}
						description={"With this option enabled, you will only have 1 open window per monitor at all times. When you switch to another window, the other windows will be minimized to the tray automatically."
							+ (IS_FIREFOX ? " Firefox: every other window, on every monitor." : "")}
						notes={["By default: disabled"]}
					/>
					{!IS_FIREFOX && (
						<SwitchOption
							id="monitors_mode"
							help={this.help("monitors")}
							icon="monitors"
							label="Show all monitors"
							checked={!!this.state.monitorAccess}
							onChange={this.toggleMonitors}
							description="The window card (hover a window) draws a map of your monitors and where the window is. With this on it knows all of them. It is on unless you switched it off."
							notes={["Recommended: enabled"]}
						/>
					)}
					<SwitchOption
						id="tabactions_mode"
						help={this.help("tabActions")}
						icon="action-buttons"
						label="Show action buttons"
						checked={p.tabactions}
						onChange={() => this.toggle("tabactions", "tabActions")}
						description="Displays buttons in every window for : opening a new tab, minimizing the window, assigning a color to the window and closing the window."
						notes={["By default: enabled"]}
					/>
				</OptionsBox>
				<OptionsBox title="Advanced settings">
					{IS_FIREFOX ? (
						<div className="toggle-box" {...this.help("incognito")}>
							<div className="toggle-box">
								<OptionTitle icon="private-windows"><strong>Allow in Private Windows</strong></OptionTitle>
							</div>
							<Description
								text={
									"If you also want to see your private tabs in the Tab Manager overview, then allow this extension in private windows: " +
									"open about:addons, click Tab Manager Plus, and on its Details tab set 'Run in Private Windows' to Allow."
								}
								notes={this.state.incognitoAllowed === undefined ? [] : ["Currently: " + (this.state.incognitoAllowed ? "allowed" : "not allowed")]}
							/>
						</div>
					) : (
						<div className="toggle-box" {...this.help("incognito")}>
							<div className="toggle-box">
								<OptionTitle icon="private-windows">
									<a href="#" onClick={this.openIncognitoOptions}>
										Allow in Incognito
									</a>
								</OptionTitle>
							</div>
							<Description
								text="If you also want to see your incognito tabs in the Tab Manager overview, then enable incognito access for this extension."
								notes={this.state.incognitoAllowed === undefined ? [] : ["Currently: " + (this.state.incognitoAllowed ? "allowed" : "not allowed")]}
							/>
						</div>
					)}
					{IS_FIREFOX && !CAN_OPEN_SHORTCUTS ? (
						<div className="toggle-box" {...this.help("shortcuts")}>
							<OptionTitle icon="shortcuts"><strong>Change shortcut key</strong></OptionTitle>
							{this.shortcutList()}
							<div className="option-description">
								If you want to disable or change the shortcut key with which to open Tab Manager Plus, you can do so in the add-ons settings: open about:addons,
								click the settings cog, and then 'Manage Extension Shortcuts'.
							</div>
						</div>
					) : (
						<div className="toggle-box" {...this.help("shortcuts")}>
							<OptionTitle icon="shortcuts"><strong>Shortcut keys</strong></OptionTitle>
							{this.shortcutList()}
							<div className="option-description">To disable or change the shortcut key with which to open Tab Manager Plus, use the Change shortcut keys button at the bottom.</div>
						</div>
					)}
				</OptionsBox>
				<OptionsBox title="Export tabs for debugging">
					<div className="toggle-box" {...this.help("debugExport")}>
						<div className="option-actions">
							<OptionIcon icon="debug-export" />
							<button type="button" id="debug_export" onClick={this.exportDebug}>Save debug file</button>
							<button type="button" id="debug_copy"
							        onClick={this.copyDebug}>{this.state.debugCopied ? "Copied" : "Copy to clipboard"}</button>
						</div>
						<Description
							text="Writes every open window and tab (title, page address, last used, pinned, active), the automatic name Tab Manager Plus gave each window, your saved windows and your settings to a JSON file (tab-manager-plus-everything-date-time.json, which Import Sessions can also read). Any password in an address (user:password@) is removed. Nothing is sent anywhere. Attach it to a bug report when a window name or a search result looks wrong."
							notes={[debugExportNote(p.openWindowCount, p.openTabCount)]}
						/>
					</div>
				</OptionsBox>
				<div className="optionsBox">
					<div className="toggle-box">
						<h4><OptionTitle icon="mouse-right">Right mouse button</OptionTitle></h4>
						<div className="option-description">With the right mouse button you can select tabs</div>
						<h4><OptionTitle icon="mouse-shift-right">Shift+Right mouse button</OptionTitle></h4>
						<div className="option-description">
							While holding shift, and pressing the right mouse button you can select all tabs between the last selected tab and the current one
						</div>
						<h4><OptionTitle icon="mouse-middle">Middle mouse button</OptionTitle></h4>
						<div className="option-description">With the middle mouse button you can close a tab</div>
						<h4><OptionTitle icon="key-enter">[Enter / Return] button</OptionTitle></h4>
						<div className="option-description">
							With the return button you can switch to the currently selected tab, or move multiple selected tabs to a new window
						</div>
					</div>
				</div>
			</div>
		);
	}
	// Chrome only: Firefox shows the steps instead (it cannot open about:addons)
	async openIncognitoOptions() {
		await browser.tabs.create({
			url: "chrome://extensions/?id=" + browser.runtime.id
		});
	}
	openShortcuts = async () => {
		if (CAN_OPEN_SHORTCUTS) {
			await browser.commands.openShortcutSettings();
		} else {
			await browser.tabs.create({ url: "chrome://extensions/shortcuts" });
		}
	}
	// The fixed bottom bar of buttons. Each shows its help in the header like
	// the option rows do (help()); on a narrow popup only the icons stay.
	footer() {
		const button = (key : HelpKey, icon : IconName, label : string, onClick : () => void, extra? : string) => (
			<button type="button" className={"options-footer-button" + (extra ? " " + extra : "")} aria-label={label} {...this.help(key)} onBlur={() => this.context.hoverIcon("")} onClick={onClick}>
				<OptionIcon icon={icon} />
				<span className="label">{label}</span>
			</button>
		);
		return (
			<div className="options-footer" key="footer">
				{button("changelog", "changelog", "Changelog", this.openChangelog)}
				{button("documentation", "help", "Help", this.openHelpPage)}
				{(!IS_FIREFOX || CAN_OPEN_SHORTCUTS) && button("shortcuts", "shortcuts", "Change shortcut keys", this.openShortcuts)}
				{this.props.onBack && button("back", "back", "Back to tabs", this.props.onBack)}
			</div>
		);
	}
	openChangelog = () => { browser.tabs.create({ url: "changelog.html" }); }
	openHelpPage = () => { browser.tabs.create({ url: "documentation.html" }); }
	// Credits for the code and images the extension ships; changelog.html
	// carries a static copy of the same text
	licenses() {
		const link = (href : string, text : string) => <a href={href} target="_blank" rel="noopener">{text}</a>;
		return (
			<div className="licenses" key="licenses">
				<div className="license">
					Tab Manager Plus is based on {link("https://github.com/dsc/Tab-Manager", "dsc/Tab-Manager")},{" "}
					{link("https://github.com/joshperry/Tab-Manager", "joshperry/Tab-Manager")} and{" "}
					{link("https://github.com/JonasNo/Tab-Manager", "JonasNo/Tab-Manager")}.
					Licensed under {link("https://www.mozilla.org/MPL/2.0/", "MPL 2.0")}.<br />
					Extension icon made by {link("https://www.freepik.com", "Freepik")} from {link("https://www.flaticon.com", "www.flaticon.com")},
					licensed under {link("https://creativecommons.org/licenses/by/3.0/", "CC BY 3.0")}.
					Font {link("https://fonts.google.com/noto/specimen/Noto+Sans", "Noto Sans")} by Google ({link("https://openfontlicense.org", "SIL OFL 1.1")}).
					Uses {link("https://react.dev", "React")} and {link("https://github.com/necolas/normalize.css", "normalize.css")} (MIT)
					and {link("https://github.com/mozilla/webextension-polyfill", "webextension-polyfill")} (MPL 2.0)
					and the {link("https://publicsuffix.org", "Public Suffix List")} (MPL 2.0).
				</div>
			</div>
		);
	}
	render() {
		var children = [];

		children.push(this.logo());
		children.push(this.optionsSection());
		children.push(this.licenses());
		children.push(<div className="clearfix" key="clear_fix" />);
		//children.push(React.createElement('h4', {}, this.props.getTip()));
		return (
			<div className="options-window" key="options_window">
				<div key="options_content">{children}</div>
				{this.footer()}
			</div>
		);
	}

	showHelp(key : HelpKey) {
		this.context.setBottomText(HELP[key]);
	}
	// Puts a setting into the popup's state and into storage.
	// A refused write puts the value storage holds back (and the theme that
	// went with it; ../optionWrites.ts, also for saves that overlap) and says
	// so in an error notice; resolves to whether the value was saved.
	async store<K extends OptionSetting>(key : K, value : ISettings[K] & Settings[K]) : Promise<boolean> {
		const show = (v : unknown) => {
			this.context.setSetting(key, v as ISettings[K] & Settings[K]);
			if (key === "theme" && v !== value) applyTheme(v as Theme);
		};
		try {
			return await optionWrites.write(key, value, this.props[key], show, (v) => saveSetting(key, v as ISettings[K] & Settings[K]));
		} catch (err) {
			console.error(err);
			this.context.showError(refusedText("save the setting", err));
			return false;
		}
	}
	// Flips an on/off setting and shows the option's help text; resolves to
	// the new value, for the options with a side effect.
	toggle = async (key : SwitchSetting, help : HelpKey) : Promise<boolean> => {
		const value = !this.props[key];
		const saved = await this.store(key, value);
		this.showHelp(help);
		return saved ? value : !value;
	}

	// the number fields hand over real numbers only (options/NumberOption.tsx)
	changeTabLimit = async (value : number) => {
		await this.store("tabLimit", value);
		this.showHelp("tabLimit");
	}
	changeTabWidth = async (value : number) => {
		if (!await this.store("tabWidth", value)) return;
		if (window.inPopup) sizePopup(value, this.props.tabHeight);
		this.showHelp("tabWidth");
	}
	changeTabHeight = async (value : number) => {
		if (!await this.store("tabHeight", value)) return;
		if (window.inPopup) sizePopup(this.props.tabWidth, value);
		this.showHelp("tabHeight");
	}
	changeSortOrder = async (order : WindowOrder) => {
		await this.store("sortOrder", order);
		this.showHelp("sortOrder");
	}
	changeTheme = async (theme : Theme) => {
		applyTheme(theme);
		await this.store("theme", theme);
		this.showHelp("theme");
	}
	changeTextSize = async (size : TextSize) => {
		await this.store("textSize", size);
		this.showHelp("textSize");
	}
	changeTextWeight = async (weight : TextWeight) => {
		await this.store("textWeight", weight);
		this.showHelp("textWeight");
	}
	toggleBadge = async () => {
		await this.toggle("badge", "badge");
		browser.runtime.sendMessage<ICommand>({command: S.update_tab_count});
	}
	changeListColumns = async (columns : ListColumns) => {
		await this.store("listColumns", columns);
		this.showHelp("listColumns");
	}
	changeBadgeCount = async (mode : BadgeCount) => {
		await this.store("badgeCount", mode);
		this.showHelp("badgeCount");
		browser.runtime.sendMessage<ICommand>({command: S.update_tab_count});
	}
	// one choice, two stored switches (helpers/popout.ts openMode)
	changeOpenMode = async (mode : OpenMode) => {
		// both switches in one write: one after the other would pass through a
		// third mode, and a failed second write would leave them contradicting
		// (a refused write puts both back, as store() does for one setting)
		const values = openModeSettings(mode);
		const shown = { openInOwnTab: this.props.openInOwnTab, openInOwnWindow: this.props.openInOwnWindow };
		const show = (v : unknown) => {
			const pair = v as typeof values;
			this.context.setSetting("openInOwnTab", pair.openInOwnTab);
			this.context.setSetting("openInOwnWindow", pair.openInOwnWindow);
		};
		try {
			// echoes and the value to go back to per stored switch, one value to show
			const pair = {
				parts: (v : unknown) => ({ ...(v as typeof values) }),
				merge: (v : unknown, part : string, partValue : unknown) => ({ ...(v as typeof values), [part]: partValue }),
			};
			if (!await optionWrites.write("openMode", values, shown, show, (v) => browser.storage.local.set(v as typeof values), pair)) return;
		} catch (err) {
			console.error(err);
			this.context.showError(refusedText("save the setting", err));
			return;
		}
		this.showHelp("openInOwnTab");
		browser.runtime.sendMessage<ICommand>({ command: S.reload_popup_controls });
	}
	toggleSessions = async () => {
		var _sessionsFeature = !this.props.sessionsFeature;
		if (!await this.store("sessionsFeature", _sessionsFeature)) return;
		// the help text only once the sync is done
		if (_sessionsFeature) await this.context.sessionSync();
		this.showHelp("sessions");
	}
	// the debug export as text, read fresh from the browser
	private debugJson = async () : Promise<{ json : string, date : Date }> => {
		const [windows, names, stored] = await Promise.all([
			browser.windows.getAll({ populate: true }),
			getLocalStorageMap<number, string>(S.windowNames),
			browser.storage.local.get(Object.keys(SETTING_DEFAULTS))
		]);
		const date = new Date();
		const data = buildEverythingExport(windows, { ...SETTING_DEFAULTS, ...stored }, {
			extension: browser.runtime.getManifest().version,
			browser: navigator.userAgent,
			exported: date,
			names
		}, this.props.sessions || []);
		data.restore = await this.restoreDiagnostic();
		return { json: JSON.stringify(data, null, 2), date };
	}
	// the worker's view of a restore: its monitors, the permission, the plan
	// for each saved window and the last restores (helpers/restoreDiagnostic.ts)
	private restoreDiagnostic = async () : Promise<unknown> => {
		try {
			const answer = await browser.runtime.sendMessage<ICommand, unknown>({
				command: S.restore_diagnostic,
				screen: popupScreen(),
				displays: await restoreDisplays()
			});
			return answer ?? { error: "the worker did not answer" };
		} catch (e) {
			return { error: String(e instanceof Error ? e.message : e) };
		}
	}
	exportDebug = async () => {
		try {
			const { json, date } = await this.debugJson();
			const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
			const a = document.createElement("a");
			a.href = url;
			a.download = everythingFileName(date);
			document.body.appendChild(a); // required for firefox
			a.click();
			a.remove();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch (e) {
			this.context.showError("The debug file could not be saved: " + (e instanceof Error ? e.message : e));
		}
	}
	private debugCopiedTimer? : ReturnType<typeof setTimeout>;
	copyDebug = async () => {
		try {
			const { json } = await this.debugJson();
			try {
				await navigator.clipboard.writeText(json);
			} catch (e) {
				const area = document.createElement("textarea");
				area.value = json;
				area.setAttribute("readonly", "");
				area.style.position = "fixed";
				area.style.opacity = "0";
				document.body.appendChild(area);
				area.select();
				const ok = document.execCommand("copy");
				area.remove();
				if (!ok) throw e;
			}
			this.setState({ debugCopied: true });
			clearTimeout(this.debugCopiedTimer);
			this.debugCopiedTimer = setTimeout(() => this.setState({ debugCopied: false }), 1500);
		} catch (e) {
			this.context.showError("Could not copy to the clipboard: " + (e instanceof Error ? e.message : e));
		}
	}
	exportSessions = () => {
		// the button is disabled then (and the note says why): nothing to do
		if (!this.props.sessions?.length) return;
		const blob = new Blob([JSON.stringify(buildSessionsFile(this.props.sessions), null, 2)], {type: "text/json"});
		var downloadAnchorNode = document.createElement("a");
		downloadAnchorNode.download = sessionsFileName(new Date());
		downloadAnchorNode.href = window.URL.createObjectURL(blob);
		downloadAnchorNode.dataset.downloadurl = ["text/json", downloadAnchorNode.download, downloadAnchorNode.href].join(":");

		const evt = new MouseEvent("click", {
			view: window,
			bubbles: true,
			cancelable: true,
		});

		document.body.appendChild(downloadAnchorNode); // required for firefox

		downloadAnchorNode.dispatchEvent(evt);
		downloadAnchorNode.remove();

		this.showHelp("exportSessions");
		this.context.reload();
	}
	// Firefox: the file picker does not work in the popup (a browser bug)
	private importBlocked = () => IS_FIREFOX && !!window.inPopup;
	importSessions = (evt : React.ChangeEvent<HTMLInputElement>) => {
		// the file picker is disabled then, with the reason as its note
		if (this.importBlocked()) return;
		// the notices of whatever came before go, and a delete still counting
		// down is written first: the import adds to what is stored after it
		this.context.closeNotices();
		try {
			let inputField = evt.target; // #session_import
			let files = evt.target.files;
			if (!files.length) {
				this.context.showError("No file selected!");
				return;
			}
			let file = files[0];
			let reader = new FileReader();

			reader.onerror = () => {
				this.context.showError("Could not read the sessions file");
				inputField.value = "";
			};
			reader.onabort = () => {
				this.context.showError("Could not read the sessions file");
				inputField.value = "";
			};
			reader.onload = async event => {
				//console.log('FILE CONTENT', event.target.result);
				var backupFile;
				try {
					backupFile = JSON.parse(event.target.result.toString());
				} catch (err) {
					console.error(err);
					this.context.showError("Could not read the sessions file: " + (err instanceof Error ? err.message : err));
					inputField.value = "";
					return;
				}
				const plan = planImport<ISavedSession>(backupFile);
				// One write through the manager, after any other change to the
				// saved windows; listed first, with new order numbers and their
				// tab indexes fixed (../sessionStore.ts); the ones with the same
				// tabs as a saved window already there are left out. Refused:
				// none is stored.
				let failed = 0;
				let already = 0;
				try {
					already = await this.context.importSavedWindows(plan.valid);
				} catch (err) {
					console.error(err);
					failed = plan.valid.length;
				}
				const summary = importSummary(plan, failed, already);
				// something restored, or all of it already there, or a foreign file
				// that gave nothing: a note; nothing restored, or the browser
				// refused some: an error
				if (importNoticeKind(plan, failed, already) === "info") this.context.showInfo(summary);
				else this.context.showError(summary);
				inputField.value = "";
			};
			reader.readAsText(file);
		} catch (err) {
			console.error(err);
			this.context.showError("Could not import the sessions file: " + (err instanceof Error ? err.message : err));
		}
		this.showHelp("importSessions");
		this.context.reload();
	}
	// Saves text as a JSON download, the way the session export does
	private downloadJson(json : string, fileName : string) {
		const blob = new Blob([json], {type: "text/json"});
		const anchor = document.createElement("a");
		anchor.download = fileName;
		anchor.href = window.URL.createObjectURL(blob);
		anchor.dataset.downloadurl = ["text/json", anchor.download, anchor.href].join(":");
		document.body.appendChild(anchor); // required for firefox
		anchor.dispatchEvent(new MouseEvent("click", { view: window, bubbles: true, cancelable: true }));
		anchor.remove();
		const url = anchor.href;
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
	exportSettings = async () => {
		try {
			const stored = await browser.storage.local.get(Object.keys(SETTING_DEFAULTS));
			const date = new Date();
			const file = buildSettingsFile({ ...SETTING_DEFAULTS, ...stored }, SETTING_DEFAULTS, {
				extension: browser.runtime.getManifest().version,
				exported: date
			});
			this.downloadJson(JSON.stringify(file, null, 2), settingsFileName(date));
		} catch (e) {
			this.context.showError("The settings file could not be saved: " + (e instanceof Error ? e.message : e));
		}
		this.showHelp("exportSettings");
	}
	importSettings = (evt : React.ChangeEvent<HTMLInputElement>) => {
		// the file picker is disabled then, with the reason as its note
		if (this.importBlocked()) return;
		this.context.closeNotices();
		const inputField = evt.target; // #settings_import
		const file = inputField.files?.[0];
		if (!file) {
			this.context.showError("No file selected!");
			return;
		}
		const reader = new FileReader();
		reader.onerror = () => {
			this.context.showError("Could not read the settings file");
			inputField.value = "";
		};
		reader.onload = async event => {
			let parsed : unknown;
			try {
				parsed = JSON.parse(event.target.result.toString());
			} catch (err) {
				console.error(err);
				this.context.showError("Could not read the settings file: " + (err instanceof Error ? err.message : err));
				inputField.value = "";
				return;
			}
			try {
				const summary = await this.applySettingsFile(parsed);
				if (summary.worked) this.context.showInfo(summary.text, ERROR_MS);
				else this.context.showError(summary.text);
			} catch (err) {
				console.error(err);
				this.context.showError("Could not import the settings file: " + (err instanceof Error ? err.message : err));
			}
			inputField.value = "";
		};
		reader.readAsText(file);
		this.showHelp("importSettings");
	}
	// Writes the valid settings of a parsed file to storage and says what it did.
	// The popup follows storage (TabManager.onStorageChanged: theme, size, layout,
	// switches), so this screen shows the new values at once. A setting that needs
	// system.display is only taken while the browser has granted it (see
	// settingsFile.ts); since 7.1.0 Chrome grants it at install, so that check
	// only matters if it is ever missing.
	private async applySettingsFile(parsed : unknown) : Promise<{ text : string, worked : boolean }> {
		const [stored, systemDisplay] = await Promise.all([
			browser.storage.local.get(Object.keys(SETTING_DEFAULTS)),
			IS_FIREFOX ? false : browser.permissions.contains({ permissions: ["system.display"] }).catch(() => false)
		]);
		const plan = planSettingsImport(parsed, { defaults: SETTING_DEFAULTS, current: { ...SETTING_DEFAULTS, ...stored }, firefox: IS_FIREFOX, systemDisplay });
		if (Object.keys(plan.values).length) {
			await browser.storage.local.set(plan.values);
			// what the worker only learns by being told
			// (the badge counts with the list: without Tab Manager Plus's own window or with it)
			if ("badge" in plan.values || "badgeCount" in plan.values || "hideOwnWindow" in plan.values) browser.runtime.sendMessage<ICommand>({ command: S.update_tab_count });
			if ("openInOwnTab" in plan.values || "openInOwnWindow" in plan.values) browser.runtime.sendMessage<ICommand>({ command: S.reload_popup_controls });
			if (!IS_FIREFOX && ("showMonitors" in plan.values || "hideWindows" in plan.values)) await this.checkMonitorAccess();
		}
		return { text: settingsSummary(plan), worked: settingsWorked(plan) };
	}
	// Chrome only. On: the system.display permission is granted at install since
	// 7.1.0; the request from this click stays for a browser that lacks it
	// (resolves true when it is granted already), and a denial leaves the
	// setting and the switch off. Off: the setting "off", which a later grant
	// never undoes. The permission is never given back here.
	toggleMonitors = async () => {
		const turnOn = !this.state.monitorAccess;
		this.monitorCheck++;
		const granted = turnOn
			? await chrome.permissions.request({ permissions: ["system.display"] }).catch(() => false)
			: false;
		const setting = switchShowMonitors(this.state.showMonitors || "unset", turnOn, granted);
		try {
			await saveSetting("showMonitors", setting);
		} catch (err) {
			console.error(err);
			this.context.showError(refusedText("save the setting", err));
		}
		await this.checkMonitorAccess();
		this.showHelp("monitors");
	}
	// Chrome needs the system.display permission (one window per monitor);
	// Firefox needs none (one window in all), a plain toggle
	toggleHide = async () => {
		if (IS_FIREFOX) {
			await this.toggle("hideWindows", "hide");
			return;
		}

		var _hide_windows = this.props.hideWindows;
		var granted = await chrome.permissions.request({ permissions: ["system.display"] });
		if (granted) {
			_hide_windows = !_hide_windows;
		} else {
			_hide_windows = false;
		}

		try {
			await saveSetting("hideWindows", _hide_windows);
			this.context.setSetting("hideWindows", _hide_windows);
		} catch (err) {
			console.error(err);
			this.context.showError(refusedText("save the setting", err));
		}
		this.showHelp("hide");
	}

}