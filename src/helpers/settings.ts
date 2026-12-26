"use strict";

import * as browser from 'webextension-polyfill';
import {readShowMonitors, resolveShowMonitors, ShowMonitors} from "./monitors";
import {readTheme, Theme} from "./theme";
import {readTextSize, readTextWeight, TextSize, TextWeight} from "./textStyle";
import {readWindowOrder, WindowOrder} from "./windowOrder";
import {mayHoldOldSessionsDefault, upgradeSessionsFeature} from "./sessionsUpgrade";
import {storedNumber, repairedNumbers} from "../popup/numberField";
import {POPUP_MIN_HEIGHT, POPUP_MAX_HEIGHT} from "./popup_size";
import type {BadgeCount} from "./badgeText";
import {readListColumns, readColumnWidth, MIN_COLUMN} from "./listColumns";
import type {ListColumns} from "./listColumns";

// The four layouts, by their storage value. The user-facing names live in
// TabManager.readablelayout().
export const LAYOUT = {
	blocks: "blocks",
	blocksBig: "blocks-big",
	rows: "horizontal",
	list: "vertical"
} as const;
export type Layout = typeof LAYOUT[keyof typeof LAYOUT];

// both block layouts: tiles in a grid, as opposed to the rows and list layouts
export function isBlockLayout(layout : Layout) : boolean {
	return layout === LAYOUT.blocks || layout === LAYOUT.blocksBig;
}

// The settings as stored in storage.local: one place for the keys and their
// defaults, typed access for the popup and the worker alike.
export interface Settings {
	layout : Layout;
	tabLimit : number;
	tabWidth : number;
	tabHeight : number;
	animations : boolean;
	windowTitles : boolean;
	tabactions : boolean;
	badge : boolean;
	// what the icon's number counts (#258): every tab, the tabs of the
	// browser window you are in, or the open windows (./badgeText.ts)
	badgeCount : BadgeCount;
	openInOwnTab : boolean;
	compact : boolean;
	// "system" | "light" | "dark", see ./theme.ts
	theme : Theme;
	// how large the popup's text is and whether plain text is bold (#99), see ./textStyle.ts
	textSize : TextSize;
	textWeight : TextWeight;
	sessionsFeature : boolean;
	// with many tabs open, tabs that come back (Undo, a saved window) come asleep (./asleep.ts)
	restoreAsleep : boolean;
	hideWindows : boolean;
	// the header's Donate and Rate buttons
	supportLinks : boolean;
	// Chrome: "Show all monitors", see ./monitors.ts
	showMonitors : ShowMonitors;
	"filter-tabs" : boolean;
	// the cards that open on hover (popup/statsHover.ts): a tab's (open or
	// saved), a window's (open or saved). The buttons' help card always shows
	tabCard : boolean;
	windowCard : boolean;
	// leaves a window whose only tab is Tab Manager Plus out of the list (./ownWindow.ts)
	hideOwnWindow : boolean;
	// the toolbar icon opens the pop-out window (./popout.ts openMode)
	openInOwnWindow : boolean;
	// how the open windows are listed (./windowOrder.ts): the order, its other
	// direction, and whether minimized windows get a section of their own
	// after the others
	sortOrder : WindowOrder;
	sortReverse : boolean;
	separateMinimized : boolean;
	// the List view's columns (./listColumns.ts): as many as fit or always
	// one, and the narrowest a column may be in px (0: the stylesheet's own)
	listColumns : ListColumns;
	listColumnWidth : number;
	// the same width for the two block layouts (0: the stylesheet's own)
	blocksColumnWidth : number;
	bigBlocksColumnWidth : number;
}

// A self-built extension may change these in defaults.local.json: build.mjs lays them over
// this table (scripts/bundle.mjs). A stored value still wins over any default.
export const SETTING_DEFAULTS : Settings = {
	// List since 7.0.1, for new installs: every earlier version wrote its
	// layout to storage, so nobody's layout changes with an update
	layout: LAYOUT.list,
	tabLimit: 0,
	tabWidth: 800,
	tabHeight: 600,
	animations: true,
	windowTitles: true,
	tabactions: true,
	badge: true,
	badgeCount: "tabs",
	openInOwnTab: false,
	compact: false,
	theme: "system",
	textSize: "normal",
	textWeight: "normal",
	sessionsFeature: true,
	restoreAsleep: true,
	hideWindows: false,
	supportLinks: true,
	showMonitors: "unset",
	"filter-tabs": false,
	tabCard: true,
	windowCard: true,
	hideOwnWindow: true,
	openInOwnWindow: false,
	sortOrder: "age",
	sortReverse: false,
	separateMinimized: true,
	listColumns: "auto",
	listColumnWidth: 0,
	blocksColumnWidth: 0,
	bigBlocksColumnWidth: 0
};

// 6.x kept the theme as a boolean `dark`; it is only read, for the move to
// `theme`, and left in storage
const LEGACY_DARK = "dark";

// Reads the settings, writes back only the ones that are missing (plus the
// version). Writing every key from a snapshot would overwrite whatever the
// worker changed in the meantime: window names, colors, the window order.
export async function readSettings(version : string) : Promise<Settings> {
	return settingsFromStored(version, await browser.storage.local.get(SETTING_READ_KEYS));
}

// the keys readSettings asks storage for
export const SETTING_READ_KEYS : string[] = [...Object.keys(SETTING_DEFAULTS), LEGACY_DARK, "version"];

// readSettings from the answer of a read the caller made: `all` holds
// SETTING_READ_KEYS as stored, and whatever else was read along (the popup's
// boot read asks for everything at once, popup/boot.ts).
export async function settingsFromStored(version : string, all : Record<string, unknown>) : Promise<Settings> {
	const legacyDark = all[LEGACY_DARK];
	const storedVersion = all.version;
	const stored : Record<string, any> = {};
	for (const key of Object.keys(SETTING_DEFAULTS)) if (key in all) stored[key] = all[key];
	const missing : Record<string, unknown> = { version: version };
	// the first run after 6.x: its written sessionsFeature false is switched
	// on when no saved window is stored (./sessionsUpgrade.ts)
	if (mayHoldOldSessionsDefault(storedVersion, stored.sessionsFeature)) {
		const { sessions } = await browser.storage.local.get("sessions");
		if (upgradeSessionsFeature(storedVersion, stored.sessionsFeature, sessions)) missing.sessionsFeature = true;
	}
	for (const key of Object.keys(SETTING_DEFAULTS)) {
		if (stored[key] === undefined || (key === "layout" && !stored[key])) missing[key] = SETTING_DEFAULTS[key];
	}
	// a number stored as text (5.x) or null (6.x) is written back as a number,
	// once: after that it is a number and nothing is repaired
	const numbers = ["tabLimit", "tabWidth", "tabHeight"] as const;
	Object.assign(missing, repairedNumbers(stored, { tabLimit: SETTING_DEFAULTS.tabLimit, tabWidth: SETTING_DEFAULTS.tabWidth, tabHeight: SETTING_DEFAULTS.tabHeight }, { tabLimit: { min: 0 }, tabWidth: { min: 450, max: 800 }, tabHeight: { min: POPUP_MIN_HEIGHT, max: POPUP_MAX_HEIGHT } }));
	// the first run after 6.x: the theme from the old dark switch (without it
	// the default, set in the loop above)
	if (stored.theme === undefined && legacyDark === true) missing.theme = "dark";
	await browser.storage.local.set(missing);
	const settings = { ...SETTING_DEFAULTS, ...stored, ...missing } as Settings;
	settings.theme = readTheme(settings.theme);
	settings.textSize = readTextSize(settings.textSize);
	settings.textWeight = readTextWeight(settings.textWeight);
	settings.sortOrder = readWindowOrder(settings.sortOrder);
	settings.listColumns = readListColumns(settings.listColumns);
	settings.listColumnWidth = readColumnWidth(settings.listColumnWidth, MIN_COLUMN.vertical);
	settings.blocksColumnWidth = readColumnWidth(settings.blocksColumnWidth, MIN_COLUMN.blocks);
	settings.bigBlocksColumnWidth = readColumnWidth(settings.bigBlocksColumnWidth, MIN_COLUMN["blocks-big"]);
	// a number field emptied in 6.x stored NaN, which comes back as null; 5.x
	// stored them as text ("650")
	for (const key of numbers) settings[key] = storedNumber(settings[key], SETTING_DEFAULTS[key]);
	return settings;
}

// The theme setting for a page that may open before the popup ever ran on
// this version (the changelog right after an update): falls back to `dark`.
export async function getTheme() : Promise<Theme> {
	const stored = await browser.storage.local.get(["theme", LEGACY_DARK]);
	return readTheme(stored.theme, stored[LEGACY_DARK]);
}

export async function getSetting<K extends keyof Settings>(key : K) : Promise<Settings[K]> {
	const result = await browser.storage.local.get({ [key]: SETTING_DEFAULTS[key] });
	return result[key] as Settings[K];
}

export function saveSetting<K extends keyof Settings>(key : K, value : Settings[K]) : Promise<void> {
	return browser.storage.local.set({ [key]: value });
}

// Chrome: "Show all monitors" as it stands now. Reads the setting and the
// system.display permission and applies the unset -> on rule (persisting it),
// see resolveShowMonitors(). `enabled`: the map shows every monitor and the
// options switch is on.
export async function currentShowMonitors() : Promise<{ setting : ShowMonitors, enabled : boolean }> {
	const [stored, granted] = await Promise.all([
		getSetting("showMonitors").catch(() => "unset" as ShowMonitors),
		browser.permissions.contains({ permissions: ["system.display"] }).catch(() => false)
	]);
	const setting = readShowMonitors(stored);
	const resolved = resolveShowMonitors(setting, granted);
	if (resolved.setting !== stored) await saveSetting("showMonitors", resolved.setting).catch(() => {});
	return resolved;
}

// What the very first paint needs, mirrored in localStorage so the popup can
// size and theme itself synchronously, before any storage read resolves.
export interface BootCache {
	tabWidth : number;
	tabHeight : number;
	theme : Theme;
	// 6.x boot caches carry this instead of `theme`
	dark? : boolean;
	layout : Layout;
	compact : boolean;
	// boot caches written before 7.2.0 have neither: normal
	textSize? : TextSize;
	textWeight? : TextWeight;
}
const BOOT_CACHE = "tmpBootCache";

export function readBootCache() : Partial<BootCache> {
	try {
		return JSON.parse(localStorage.getItem(BOOT_CACHE) || "{}");
	} catch (e) {
		return {};
	}
}

export function writeBootCache(s : Pick<Settings, "tabWidth" | "tabHeight" | "theme" | "layout" | "compact" | "textSize" | "textWeight">) {
	try {
		const cache : BootCache = { tabWidth: s.tabWidth, tabHeight: s.tabHeight, theme: s.theme, layout: s.layout, compact: s.compact, textSize: s.textSize, textWeight: s.textWeight };
		localStorage.setItem(BOOT_CACHE, JSON.stringify(cache));
	} catch (e) {
		// storage full or blocked: the next open just takes the slow path
	}
}
