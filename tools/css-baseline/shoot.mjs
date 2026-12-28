// shoot.mjs <outdir> [--only <substring>] [--keep] [--scales | --scales-only | --no-scales] [--ext-css] [--scrollbars] [--chrome] [--jobs <n>]
//
//   <outdir> / --out <dir>  where the PNGs go (wiped first unless --keep)
//   --only <substring>      shoot only the names containing it
//   --keep                  do not wipe the output directory first
//   --no-scales             (default) the dpr-1 matrix only, exactly as before
//   --scales                the dpr-1 matrix plus the scale axis (SCALES below)
//   --scales-only           the scale axis only
//   --ext-css               emulate the stylesheet Chrome injects into every
//                           extension page (see EXT_CSS below); off by default
//   --scrollbars            classic (non-overlay) scrollbars, as Chrome on
//                           Windows draws them; off by default (puppeteer
//                           launches with --hide-scrollbars)
//   --chrome                bundle the popup as the Chrome build (see README)
//   --jobs <n>              page loads run at once over the one shared browser
//                           (default min(6, availableParallelism); 1 = strictly
//                           one after the other)
//
// Rebuilds tools/css-baseline/app from the CSS that is on disk right now, serves
// it, and screenshots a fixed matrix of the REAL popup in headless Chrome.
//
// Everything that could drift between two runs is pinned:
//   * Date.now() is frozen to a fixed absolute instant in fake-browser.js, so
//     every "x ago" label (window age, saved-session age, changelog <time>) is
//     constant forever, not just within a run.
//   * Math.random() is seeded in fake-browser.js.
//   * animations: false in the fake store -> the app renders with
//     #root.no-animations, and prefers-reduced-motion: reduce is emulated too.
//   * Fixed viewport, fixed deviceScaleFactor (1, or the scale's), srgb colour
//     profile, no font hinting.
//   * Every page gets its own fresh browser context, so the app's boot cache in
//     localStorage cannot carry the previous page's theme/layout into the first
//     frame. The same isolation is what makes --jobs safe: one task is one
//     page load (one size x state[, scale], or one standalone page) in its own
//     context, with its own viewport, media emulation, init scripts and
//     virtual mouse, so tasks share nothing but the browser process and run
//     through a small concurrency pool. Output names do not depend on order.
//   * The virtual mouse is never moved, except in `options-hover`: every other
//     interaction is an in-page element.click(), so no :hover state is entered.
//   * activeElement is blurred and caret-color is forced transparent before each
//     shot, so no text caret is caught half-blinked.
//   * Before every shot we wait for fonts, for every <img> to be complete, for
//     the transient .tab.enter class to clear, and for two animation frames.
//
// Output file names: <state>-<layout>-<theme>-<width>.png, and for the scale
// axis <state>-<layout>-<theme>-<width>@<scale>.png (e.g. @z125, @os150).
import {mkdirSync} from 'node:fs'
import {availableParallelism} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {buildApp} from './build-app.mjs'
import {serve} from './serve.mjs'
import {emptyToolDir} from '../../scripts/outputDir.mjs'
import {launchBrowser} from '../chrome-launch.mjs'

const here = dirname(fileURLToPath(import.meta.url))

const USAGE = 'usage: node tools/css-baseline/shoot.mjs <outdir> [--only <substring>] [--keep] [--scales | --scales-only | --no-scales] [--ext-css] [--scrollbars] [--chrome] [--jobs <n>]'
const argv = process.argv.slice(2)
// the short popup's height setting (`short-*` states); a tree whose minimum is higher shoots its minimum
let shortHeight = 200
let outArg = null, only = null, keep = false, scaleMode = 'none', extCss = false, scrollbars = false, chrome = false
let jobs = Math.min(6, availableParallelism()), dpr = 1
for (let i = 0; i < argv.length; i++) {
	const a = argv[i]
	if (a === '--only') only = argv[++i]
	else if (a === '--out') outArg = argv[++i]
	else if (a === '--keep') keep = true
	else if (a === '--scales') scaleMode = 'both'
	else if (a === '--scales-only') scaleMode = 'only'
	else if (a === '--no-scales') scaleMode = 'none'
	else if (a === '--ext-css') extCss = true
	else if (a === '--scrollbars') scrollbars = true
	else if (a === '--chrome') chrome = true
	// --dpr <s>: the whole dpr-1 matrix at deviceScaleFactor s (OS display scale), same names; not pixel-comparable to dpr 1
	else if (a === '--dpr') dpr = Number(argv[++i])
	else if (a === '--short-height') shortHeight = Number(argv[++i])
	else if (a === '--jobs') {
		jobs = Number(argv[++i])
		if (!Number.isInteger(jobs) || jobs < 1) { console.error('--jobs needs a positive integer\n' + USAGE); process.exit(2) }
	}
	else if (a.startsWith('--')) { console.error('unknown flag ' + a + '\n' + USAGE); process.exit(2) }
	else if (!outArg) outArg = a
}
if (!outArg) {
	console.error(USAGE)
	process.exit(2)
}
const OUT = resolve(outArg)

// ---------------------------------------------------------------- the matrix
const WIDTHS = [
	{name: '800x600', w: 800, h: 600},   // the popup's own default size
	{name: '1100x700', w: 1100, h: 700}, // above the 1001px breakpoint
	{name: '380x900', w: 380, h: 900},   // below the 540px breakpoint (sidebar)
]
// The short popup (#254): the real popup page (popup.html?popup=true, so
// src/helpers/popup_size.ts sizes it) with the Popup Height setting at
// --short-height (default 200), in a viewport that high. At a browser zoom
// the height is not divided by it: Chrome caps a popup at 600 px of the
// screen, and 200 CSS px at 150% (300) is under that; the width is (800 at
// 150% is 1200, capped to 533 CSS px). Shot at dpr 1 and @z150 only.
const SHORT = () => [{name: '800xshort', w: 800, h: shortHeight, keepHeight: true}]
const THEMES = ['light', 'dark']
const LAYOUTS = ['blocks', 'blocks-big', 'horizontal', 'vertical']
// the settings an import state changes, put back before it (the light and dark shots share one page, so the dark one would find them already changed)
const RESET_IMPORTED = {compact: false, tabLimit: 0, windowTitles: true, hideWindows: false, showMonitors: 'unset'}

/**
 * A popup state. `layouts` limits which layouts it is shot in at dpr 1,
 * `scaleLayouts` which layouts it is shot in on the scale axis.
 */
// what the rtl states load with (newPage `fake`): tab id -> title
// (fake-browser.js reads window.__fakeTitles) and the open windows' names
const RTL = {
	titles: {
		2: 'مستودع المشروع الجديد مع وصف طويل جدا لا يتسع في سطر واحد أبدا مهما كانت النافذة عريضة، ونهايته هنا – GitHub',
		3: 'כותרת ארוכה מאוד בעברית של לשונית שלא נכנסת בשורה אחת גם בחלון רחב מאוד, והסוף שלה נמצא כאן – ויקיפדיה',
		11: 'שלום',
	},
	seed: {windowNames: {101: 'نافذة العمل مع اسم طويل جدا لا يتسع في عنوان النافذة أبدا مهما كانت عريضة، ونهايته هنا', 102: 'חלון', 103: 'Research'}},
}

// what the tab group states load with (newPage `fake`, fake-browser.js reads
// window.__fakeGroups). Labels are 1 or 2 cells (labelCells), the name on one
// line or two (labelLines): in Work "Bugs" (orange, 2 cells, one line) on the
// pinned tab and "Tab Manager work" (purple, 2 cells, two lines) on the other
// eight, so the band wraps at 380 wide and at 800; "X" (cyan, 1 cell, a
// capital) and "Reddit" (red, 2 cells, one line) in Life; an unnamed group
// (the dot) in Research. GROUPS_COLLAPSED: the same with Reddit collapsed in
// the browser, as the browser's own collapse reaches the popup.
const GROUPS = {
	groups: [
		{id: 505, title: 'Bugs', color: 'orange', collapsed: false, tabs: [1]},
		{id: 501, title: 'Tab Manager work', color: 'purple', collapsed: false, tabs: [2, 3, 4, 5, 6, 7, 8, 9]},
		{id: 502, title: 'X', color: 'cyan', collapsed: false, tabs: [12]},
		{id: 503, title: 'Reddit', color: 'red', collapsed: false, tabs: [13, 14, 15]},
		{id: 504, title: '', color: 'grey', collapsed: false, tabs: [20, 21]},
	],
}
const GROUPS_COLLAPSED = {groups: GROUPS.groups.map((g) => g.id === 503 ? {...g, collapsed: true} : g)}

const STATES = [
	// the short popup (SHORT): the frame, the search box, the options screen and the list scrolled to its end
	{name: 'short', short: true, layouts: LAYOUTS, scaleLayouts: LAYOUTS, apply: {}},
	{name: 'short-search', short: true, layouts: LAYOUTS, scaleLayouts: LAYOUTS, apply: {search: 'github'}},
	{name: 'short-end', short: true, layouts: LAYOUTS, scaleLayouts: LAYOUTS, apply: {scrollEnd: true}},
	{name: 'short-options', short: true, layouts: ['blocks'], scaleLayouts: ['blocks'], apply: {overlay: 'options'}},
	{name: 'plain', layouts: LAYOUTS, scaleLayouts: LAYOUTS, apply: {}},
	{name: 'search', layouts: LAYOUTS, scaleLayouts: ['blocks'], apply: {search: 'github'}},
	{name: 'dup', layouts: LAYOUTS, scaleLayouts: ['blocks'], apply: {dup: true}},
	// a search that hits inside title words ("redirect", "Request", "React",
	// "reddit"): the List view shows the matched parts in bold. dpr 1, List only
	{name: 'search-title', layouts: ['vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {search: 're'}},
	// "Highlight recently active tabs" clicked (the fixture's lastAccessed: 6
	// tabs within the hour). dpr 1, blocks + List, 800x600 and 380x900 only
	{name: 'recent', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {recent: 1}},
	// its second and third click (recent: the level, 0..3)
	{name: 'recent2', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {recent: 2}},
	{name: 'recent3', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {recent: 3}},
	// the options screen replaces the whole window container, so the layout
	// underneath it makes no difference: one layout is enough
	{name: 'options', layouts: ['blocks'], scaleLayouts: ['blocks'], apply: {overlay: 'options'}},
	// the same screen scrolled to the "Popup size" box (width and height side by
	// side when the options box is wide enough, stacked when it is narrow)
	{name: 'options-popupsize', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Popup size'}},
	// the same screen scrolled to the "Window style" box, whose switches sit
	// below the fold of `options`: dark (on in the dark theme), compact (off),
	// animations (off) and window titles (on), so both switch states show
	{name: 'options-switches', layouts: ['blocks'], scaleLayouts: ['blocks'], apply: {overlay: 'options', scrollTo: 'Window style'}},
	// the same screen scrolled to the "Advanced settings" box (incognito /
	// private windows, shortcut key, changelog links); dpr 1 only
	{name: 'options-advanced', layouts: ['blocks'], scaleLayouts: ['blocks'], scales: ['z150'], apply: {overlay: 'options', scrollTo: 'Advanced settings'}},
	// the same box with the `compact` setting on (shortcut list in compact mode); also at z150
	{name: 'options-advanced-compact', layouts: ['blocks'], scaleLayouts: ['blocks'], scales: ['z150'], apply: {overlay: 'options', scrollTo: 'Advanced settings', store: {compact: true}}},
	// the same screen scrolled to the "Window settings" box: "Minimize inactive
	// windows" (its Firefox note) and, in the Chrome build, "Show all monitors":
	// on (fake permission granted, setting "unset" -> "on"), off when the
	// setting is "off", off when the permission is not granted. dpr 1 only
	{name: 'options-window', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Window settings'}},
	{name: 'options-window-monitors-off', chromeOnly: true, layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Window settings', store: {showMonitors: 'off'}}},
	{name: 'options-window-denied', chromeOnly: true, layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Window settings', store: {showMonitors: 'unset'}, granted: false}},
	// "Show tab groups" (Chrome, Edge: tabGroups is an optional permission):
	// granted, the switch on; not granted, the switch off. Scrolled to the
	// switch after it, so the row and its text are in the shot
	{name: 'options-window-groups', chromeOnly: true, layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', optionalGroups: true, scrollInto: '[for="hide_own_window"]'}},
	{name: 'options-window-groups-off', chromeOnly: true, layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', optionalGroups: true, granted: false, scrollInto: '[for="hide_own_window"]'}},
	// the same screen scrolled to the "Session Management" box (export/import
	// with the fixture's two saved sessions) and to the "Export tabs for
	// debugging" box (its two buttons and the window/tab count). dpr 1 only
	{name: 'options-sessions', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Session Management'}},
	// no saved windows: Export/Backup Sessions is disabled, its note says why
	{name: 'options-sessions-empty', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Session Management', store: {sessions: {}}}},
	// importing a backup with one good window, one without tabs and one without
	// an id: the note under the picker says what was restored and skipped (from
	// the fixture's saved windows, so the second run does not find it there)
	{name: 'options-sessions-imported', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Session Management', freshSessions: true, importFile: JSON.stringify([
		{id: 'imp1', name: 'Imported', color: '#888', date: 1, sessionStartTime: 1, customName: false, incognito: false, windowsInfo: {id: 1}, tabs: [{id: 1, index: 0, url: 'https://example.com', title: 'Example'}]},
		{id: 'imp2', windowsInfo: {id: 2}, tabs: []},
		{windowsInfo: {id: 3}, tabs: [{id: 1, index: 0, url: 'https://example.org'}]}])}},
	// a backup with "Tax 2029" (the same tabs in the same order, another id) and
	// one new window: the new one is restored, "Tax 2029" is already there
	// (src/popup/sessionStore.ts importSessions)
	{name: 'options-sessions-imported-dup', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Session Management', freshSessions: true, importFile: JSON.stringify([
		{id: 'dup1', name: 'Taxes', color: 'color2', date: 1, sessionStartTime: 1, customName: true, incognito: false, windowsInfo: {id: 1}, tabs: [
			{id: 1, index: 0, url: 'https://docs.google.com/document/d/q3-planning', title: 'Q3 planning'},
			{id: 2, index: 1, url: 'https://mail.google.com/mail/u/0/#inbox', title: 'Inbox'},
			{id: 3, index: 2, url: 'https://www.amazon.com/s?k=mechanical+keyboard', title: 'Keyboard'}]},
		{id: 'imp1', name: 'Imported', color: '#888', date: 1, sessionStartTime: 1, customName: false, incognito: false, windowsInfo: {id: 1}, tabs: [{id: 1, index: 0, url: 'https://example.com', title: 'Example'}]}])}},
	{name: 'options-sessions-badimport', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Session Management', importFile: '{"a":1}'}},
	// the "Settings backup" box (Export Settings / Import Settings, side by side
	// when wide, stacked when narrow). dpr 1 only
	{name: 'options-settings', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Settings backup'}},
	// importing a settings file (src/popup/settingsFile.ts): Compact mode, the tab limit and
	// the window titles change (the screen follows at once: compact is on in the shot), a
	// setting of the same value counts as already the same, an unknown key and a wrong type
	// are skipped, and the two settings that need the system.display permission are skipped
	// because it is not granted (`granted: false`): a notice with the summary. Chrome build
	{name: 'options-settings-imported', chromeOnly: true, layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Settings backup', granted: false, store: RESET_IMPORTED, importInput: '#settings_import', importFile: JSON.stringify({
		format: 'tab-manager-plus-export', version: 1, kind: 'settings', extension: '7.0.0', exported: '2030-01-02T03:04:05.000Z',
		settings: {compact: true, tabLimit: 15, windowTitles: false, badge: true, animations: false, hideWindows: true, showMonitors: 'on', tabWidth: 'wide', foo: 1}}, null, 2)}},
	// the same with the permission granted: they are applied
	{name: 'options-settings-imported-granted', chromeOnly: true, layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Settings backup', store: RESET_IMPORTED, importInput: '#settings_import', importFile: JSON.stringify({
		format: 'tab-manager-plus-export', version: 1, kind: 'settings', settings: {compact: true, hideWindows: true, showMonitors: 'on'}})}},
	// the screen follows an import at once: the switches of "Window style" (Compact mode on, Window titles and
	// Donate and Rate buttons off) after a settings file changed them
	{name: 'options-settings-imported-switches', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Window style', store: {...RESET_IMPORTED, supportLinks: true}, importInput: '#settings_import', importFile: JSON.stringify({format: 'tab-manager-plus-export', version: 1, kind: 'settings', settings: {compact: true, windowTitles: false, supportLinks: false}})}},
	// a saved windows file given to Import Settings: the red notice says so
	{name: 'options-settings-wrongfile', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Settings backup', importInput: '#settings_import', importFile: JSON.stringify({format: 'tab-manager-plus-export', version: 1, sessions: []})}},
	// and a settings file given to Import Sessions
	{name: 'options-sessions-settingsfile', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Session Management', importFile: JSON.stringify({format: 'tab-manager-plus-export', version: 1, kind: 'settings', settings: {compact: true}})}},
	{name: 'options-debug', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Export tabs for debugging'}},
	// the "Popup icon" box: Count Tabs, The icon counts (#258), The icon opens
	{name: 'options-icon', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Popup icon'}},
	{name: 'options-icon-window', layouts: ['blocks'], scaleLayouts: [], apply: {overlay: 'options', scrollTo: 'Popup icon', store: {badgeCount: 'window'}}},
	// the window colour/name screen does take the layout as a prop
	{name: 'windowopts', layouts: ['blocks', 'vertical'], scaleLayouts: ['blocks'], apply: {overlay: 'colors'}},
	// the same screen opened on the saved window "Conference reading" (its
	// colour action), empty and with a name typed; then the card after the
	// name was typed and a colour picked (src/popup/sessionEdit.ts)
	{name: 'saved-opts', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {overlay: 'session-colors'}},
	{name: 'saved-opts-typed', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {overlay: 'session-colors', typeName: 'Q3 conference notes'}},
	{name: 'saved-renamed', layouts: ['blocks', 'vertical', 'horizontal', 'blocks-big'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {overlay: 'session-colors', typeName: 'Q3 conference notes', pickColor: 'color9', scrollInto: '#session-s1'}},
	// the saved window's title opens the name / colour screen like an open
	// window's title does: the mouse on the title of "Conference reading" (the
	// title's own hover mark, over the window card), the screen it opens, and a
	// window saved without a name of its own ("Tax 2029" is stored as "Stale name
	// from save time" with customName false: card title, placeholder and window
	// card show the automatic name made from its tabs). dpr 1
	{name: 'saved-title-hover', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {}, stats: '#session-s1 .windowName'},
	{name: 'saved-title-opts', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {overlay: 'session-title'}},
	{name: 'saved-auto-name', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {savedAuto: 's2', scrollInto: '#session-s2'}},
	{name: 'saved-auto-name-opts', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {savedAuto: 's2', overlay: 'session-title-s2'}},
	{name: 'saved-auto-name-compact', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {savedAuto: 's2', store: {compact: true}, scrollInto: '#session-s2'}},
	{name: 'saved-auto-name-stats', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {savedAuto: 's2'}, stats: '#session-s2 .windowTitle'},
	// editing a saved window far down the list through its title: name typed,
	// colour picked, the screen closes and the popup scrolls back to the saved
	// window by itself (the shot does not scroll; the page starts at the top)
	{name: 'saved-edit-scroll', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {overlay: 'session-title-s2', typeName: 'Tax 2029 (filed)', pickColor: 'color9', afterWait: 500}},
	// saved windows with titles longer than the card (a long sentence and one
	// long word run): the full title as far as it fits, in every layout, with
	// the mouse on the first one's title (the hover mark), and the name screen a
	// click on it opens (patch sesstitle)
	{name: 'saved-long-title', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], apply: {savedLong: true, scrollInto: '#session-s1'}},
	{name: 'saved-long-title-hover', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], apply: {savedLong: true, scrollInto: '#session-s1'}, stats: '#session-s1 .windowName'},
	{name: 'saved-long-title-opts', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {savedLong: true, overlay: 'session-title'}},
	// right-to-left text (dir="auto"): long Arabic and Hebrew tab titles, open and
	// saved window names; cut at their end, the ellipsis on the left. `-opts`: the
	// saved window's name screen. Light, Blocks and List, 800x600
	{name: 'rtl', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], themes: ['light'], fake: RTL, apply: {rtl: true}},
	{name: 'rtl-saved', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], themes: ['light'], fake: RTL, apply: {rtl: true, scrollInto: '#session-s1'}},
	{name: 'rtl-hover', layouts: ['vertical'], scaleLayouts: [], widths: ['800x600'], themes: ['light'], fake: RTL, apply: {rtl: true}, stats: '#tab-2'},
	{name: 'rtl-opts', layouts: ['vertical'], scaleLayouts: [], widths: ['800x600'], themes: ['light'], fake: RTL, apply: {rtl: true, overlay: 'session-title'}},
	// the browser's tab groups (GROUPS): the bands, the name labels (1 and 2
	// cells, one and two lines, a band that wraps) and the List view's header lines. Only these
	// states have a tabGroups API. Every layout, light and dark, 800x600 and 380x900
	{name: 'tab-groups', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], fake: GROUPS, apply: {}},
	// Reddit collapsed in the browser (GROUPS_COLLAPSED): its label alone with
	// the › and the count badge, its header line alone in the list
	{name: 'tab-groups-collapsed', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], fake: GROUPS_COLLAPSED, apply: {}},
	// two tabs selected (Ctrl+click): Gmail, in no group, so Life's "Group
	// selected" button shows, and a tab of Reddit. Every layout, light, 800x600 and 380x900
	{name: 'tab-groups-selected', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], fake: GROUPS,
		apply: {clicks: [{sel: '#tab-10:not(.selected)', ctrl: true, optional: true}, {sel: '#tab-14:not(.selected)', ctrl: true, optional: true}]}},
	// Reddit's options open (its ⋯ clicked) with Gmail selected, so "Add
	// selected tabs 1" shows. The layouts share one page: a menu still open
	// from the layout before is not clicked shut
	{name: 'tab-groups-menu', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], fake: GROUPS,
		apply: {clicks: [{sel: '#tab-10:not(.selected)', ctrl: true, optional: true},
			{sel: '#window-102 :is(.tab-group-label, .tab-group-header):not(.open):not(.static) > .group-more', optional: true}]}},
	// the "Window style" box with the real mouse on it: over the Compact mode
	// switch (which shows its help text in the header), then onto that option's
	// description text. The only state that moves the mouse, so :hover applies.
	// On the scale axis only at `scales`.
	{name: 'options-hover', layouts: ['blocks'], scaleLayouts: ['blocks'], scales: ['z150'], apply: {overlay: 'options', scrollTo: 'Window style'}, hover: 'Compact mode'},
	// the stats cards: the real mouse rests on a tab (the muted second Lofi tab
	// in "Life": every line of the tab card) / on the title of "Work" (the
	// window card opens anywhere on a window that is not a tab, under the
	// pointer) until the card is open. dpr 1, 800x600 and 380x900 only
	{name: 'tab-stats', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {}, stats: '#tab-15'},
	// the same card for a tab in a group: the "in group Tab Manager work" line (GROUPS)
	{name: 'tab-stats-group', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], fake: GROUPS, apply: {}, stats: '#tab-2'},
	// the same card for a tab of a saved window (src/popup/stats.ts savedTabStats):
	// the pinned Hacker News tab of "Conference reading" (open twice in Research),
	// its Wikipedia tab (open once), the unopened react tab, and an open tab that
	// is also saved ("Also saved in"). dpr 1, 800x600 and 380x900 only
	{name: 'saved-tab-stats', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {}, stats: '#sessiontab_s1_0'},
	{name: 'saved-tab-stats-wiki', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {}, stats: '#sessiontab_s1_1'},
	{name: 'saved-tab-stats-s2', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {}, stats: '#sessiontab_s2_2'},
	{name: 'tab-stats-saved', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {}, stats: '#tab-19'},
	{name: 'window-stats', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {}, stats: '#window-101 .windowTitle'},
	// the saved window's card (src/popup/stats.ts savedWindowStats) with its
	// landing preview (helpers/geometry.ts predictLanding), the mouse on the
	// title: "Conference reading" (saved at 0,0 1600x900: lands as saved),
	// "Tax 2029" (saved on the second monitor: the default Firefox build knows
	// only the popup's monitor, so it is moved onto it), "Conference reading"
	// saved maximized (fills the popup's monitor), and, Chrome build only
	// (--chrome, every monitor known), "Tax 2029" landing on monitor 2 of 2.
	// dpr 1
	{name: 'saved-window-stats', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {}, stats: '#session-s1 .windowTitle'},
	{name: 'saved-window-stats-s2', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {}, stats: '#session-s2 .windowTitle'},
	{name: 'saved-window-stats-max', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {savedInfo: {id: 's1', info: {state: 'maximized'}}}, stats: '#session-s1 .windowTitle'},
	// a saved window whose tabs changed 3 hours ago (`updated`,
	// src/popup/savedUpdated.ts): its card says "created 2 days ago" and "last
	// saved 3 hours ago", as does the card of one of its tabs
	{name: 'saved-updated-window-stats', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {savedUpdated: {id: 's1', ago: 3 * 3600e3}}, stats: '#session-s1 .windowTitle'},
	{name: 'saved-updated-tab-stats', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {savedUpdated: {id: 's1', ago: 3 * 3600e3}}, stats: '#sessiontab_s1_1'},
	{name: 'saved-window-stats-monitors', chromeOnly: true, layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {}, stats: '#session-s2 .windowTitle'},
	// saved maximized on the second monitor (its work area 1920,-180 2560x1400, as saved: with the few pixels a maximized window overhangs): comes back maximized there, not on the popup's
	{name: 'saved-window-stats-max-monitor', chromeOnly: true, layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {savedInfo: {id: 's2', info: {state: 'maximized', left: 1912, top: -188, width: 2576, height: 1416}}}, stats: '#session-s2 .windowTitle'},
	// saved maximized on a monitor that is gone (5000,0): comes back maximized on the popup's monitor
	{name: 'saved-window-stats-max-gone', chromeOnly: true, layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {savedInfo: {id: 's2', info: {state: 'maximized', left: 5000, top: 0, width: 1920, height: 1040}}}, stats: '#session-s2 .windowTitle'},
	// the List view's freshness bars (src/popup/freshness.ts; every List view
	// shot has them, the fixture's lastAccessed spans 0 min .. 14 days), here
	// also in compact mode. dpr 1, 800x600 only
	{name: 'fresh', layouts: ['vertical'], scaleLayouts: [], widths: ['800x600'], apply: {}},
	{name: 'fresh-compact', layouts: ['vertical'], scaleLayouts: [], widths: ['800x600'], apply: {store: {compact: true}}},
	// the Text size and Text weight settings (#99, css/base/tokens.css, src/helpers/textStyle.ts):
	// every layout at Small and at Large, also in compact mode, and in bold, at the popup's
	// size and at the sidebar's width. Normal is every other shot. Light only, but for
	// Large + Bold (the widest text), which is shot in both themes
	{name: 'text-small', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {store: {textSize: 'small'}}},
	{name: 'text-large', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {store: {textSize: 'large'}}},
	{name: 'text-small-compact', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {store: {textSize: 'small', compact: true}}},
	{name: 'text-large-compact', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {store: {textSize: 'large', compact: true}}},
	{name: 'text-bold', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {store: {textWeight: 'bold'}}},
	{name: 'text-large-bold', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], apply: {store: {textSize: 'large', textWeight: 'bold'}}},
	// the same settings where the text is: a search with bold hits in the titles (List), a tab's
	// hover card, the saved windows, and the options screen with the two choices themselves
	{name: 'text-large-search', layouts: ['vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {search: 're', store: {textSize: 'large'}}},
	{name: 'text-bold-search', layouts: ['vertical'], scaleLayouts: [], widths: ['800x600'], themes: ['light'], apply: {search: 're', store: {textWeight: 'bold'}}},
	{name: 'text-large-tab-stats', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], themes: ['light'], apply: {store: {textSize: 'large'}}, stats: '#tab-15'},
	{name: 'text-large-saved', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {store: {textSize: 'large'}, scrollInto: '#session-s1'}},
	{name: 'text-small-options', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {overlay: 'options', scrollTo: 'Window style', store: {textSize: 'small'}}},
	{name: 'text-large-options', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {overlay: 'options', scrollTo: 'Window style', store: {textSize: 'large'}}},
	{name: 'text-large-bold-options', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {overlay: 'options', scrollTo: 'Window style', store: {textSize: 'large', textWeight: 'bold'}}},
	{name: 'text-large-options-top', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {overlay: 'options', store: {textSize: 'large'}}},
	// the two ends of the scale: Very small (0.8) and Very large (1.3), where text is most likely to
	// run out of its box
	{name: 'text-xsmall', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {store: {textSize: 'x-small'}}},
	{name: 'text-xsmall-compact', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {store: {textSize: 'x-small', compact: true}}},
	{name: 'text-xlarge', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {store: {textSize: 'x-large'}}},
	{name: 'text-xlarge-compact', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {store: {textSize: 'x-large', compact: true}}},
	{name: 'text-xlarge-bold', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], apply: {store: {textSize: 'x-large', textWeight: 'bold'}}},
	{name: 'text-xlarge-search', layouts: ['vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {search: 're', store: {textSize: 'x-large'}}},
	{name: 'text-xlarge-tab-stats', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], themes: ['light'], apply: {store: {textSize: 'x-large'}}, stats: '#tab-15'},
	{name: 'text-xlarge-saved', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {store: {textSize: 'x-large'}, scrollInto: '#session-s1'}},
	{name: 'text-xsmall-options', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {overlay: 'options', scrollTo: 'Window style', store: {textSize: 'x-small'}}},
	{name: 'text-xlarge-bold-options', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {overlay: 'options', scrollTo: 'Window style', store: {textSize: 'x-large', textWeight: 'bold'}}},
	{name: 'text-xlarge-options-top', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600', '380x900'], themes: ['light'], apply: {overlay: 'options', store: {textSize: 'x-large'}}},
	// selecting saved tabs (src/popup/sessionKeys.ts): Ctrl+click the muted Lofi
	// tab in "Life", then Ctrl+click the second tab of the saved window
	// "Conference reading" and Shift+right-click its fourth. A saved tab clears
	// the open-tab selection; the range stays inside the saved window. The saved
	// windows are scrolled into view. dpr 1, blocks + List, 800x600 and 380x900
	{name: 'saved-select', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{sel: '#tab-15', ctrl: true}, {sel: '#sessiontab_s1_1', ctrl: true}, {sel: '#sessiontab_s1_3', shift: true, button: 2}],
		scrollInto: '#session-s1'}},
	// deleting saved windows (src/popup/pendingDelete.ts): the card is hidden at
	// once and the Undo notice shows over the bottom bar. The clock is frozen
	// after the click so the countdown reads 8s and the bar is full. One delete
	// (blocks + List, 800x600 and 380x900), then a second one on top of it: the
	// notice names both. dpr 1
	{name: 'saved-delete', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{sel: '#session-s1 .icon.tabaction.delete'}], freezeClock: true, scrollEnd: true}},
	{name: 'saved-delete-two', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{sel: '#session-s1 .icon.tabaction.delete'}, {sel: '#session-s2 .icon.tabaction.delete'}], freezeClock: true}},
	// deleting selected saved tabs (src/popup/savedDelete.ts): Ctrl+click two tabs
	// of "Conference reading", then the trash button; the tabs are hidden at once
	// and the Undo notice names them. The clock is frozen as for saved-delete.
	// dpr 1, blocks + List, 800x600 and 380x900
	{name: 'saved-tabs-delete', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{sel: '#sessiontab_s1_1', ctrl: true}, {sel: '#sessiontab_s1_3', ctrl: true}, {sel: '.icon.windowaction.trash'}],
		freezeClock: true, scrollInto: '#session-s1'}},
	// the same with Ctrl+Delete instead of the button
	{name: 'saved-tabs-delete-key', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{sel: '#sessiontab_s1_0', ctrl: true}, {key: 46, ctrl: true}], freezeClock: true, scrollInto: '#session-s1'}},
	// every tab of "Tax 2029" selected (Ctrl+click the first, Shift+right-click
	// the last) and deleted: the saved window goes with them
	{name: 'saved-tabs-delete-all', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{sel: '#sessiontab_s2_0', ctrl: true}, {sel: '#sessiontab_s2_2', shift: true, button: 2}, {sel: '.icon.windowaction.trash'}],
		freezeClock: true, scrollEnd: true}},
	// tabs of both saved windows at once
	{name: 'saved-tabs-delete-two', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{sel: '#sessiontab_s1_2', ctrl: true}, {sel: '#sessiontab_s2_1', ctrl: true}, {sel: '#sessiontab_s2_2', ctrl: true}, {sel: '.icon.windowaction.trash'}],
		freezeClock: true, scrollEnd: true}},
	// tabs deleted, then Undo clicked: everything is back
	{name: 'saved-tabs-undo', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{sel: '#sessiontab_s1_1', ctrl: true}, {sel: '.icon.windowaction.trash'}, {sel: '.notice-undo', optional: true}], scrollInto: '#session-s1'}},
	// the notices (src/popup/views/Notice.tsx, src/popup/notices.ts). The clock
	// and the bars are held still, `barAt` of the way drained: the Undo notice
	// with its key caps and close button, half way, and with the mouse over it
	// (the countdown waits); an error from a refused write (the fake storage
	// throws a quota error, from step 0 on) over the Undo notice, and one from a name typed into the saved window's name screen (its write is refused); a long error in the narrow popup;
	// Ctrl+Z after a delete (everything is back, no notice). dpr 1
	{name: 'notice-undo-half', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{sel: '#session-s1 .icon.tabaction.delete'}], freezeClock: true, barAt: 0.5, scrollEnd: true}},
	// an open tab closed with a middle click: the Undo notice of a close (the fake browser keeps the tab open)
	{name: 'notice-undo-close', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{sel: '#tab-15', button: 1}], freezeClock: true, barAt: 0.5}},
	{name: 'notice-undo-hover', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{sel: '#session-s1 .icon.tabaction.delete'}], freezeClock: true, barAt: 0.3, noticeHover: true, scrollEnd: true}},
	{name: 'notice-error-save', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {quota: true,
		clicks: [{sel: '#window-101 .icon.save'}], freezeClock: true, barAt: 0.4, scrollEnd: true}},
	{name: 'notice-error-undo', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {quota: true,
		clicks: [{sel: '#session-s1 .icon.tabaction.delete'}, {sel: '#window-101 .icon.save'}], freezeClock: true, barAt: 0.25, scrollEnd: true}},
	{name: 'notice-error-rename', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {quota: true, overlay: 'session-colors', typeName: 'Q3 conference notes', freezeClock: true, barAt: 0.1}},
	// the popup built for another service worker than the one it talks to (src/popup/workerCheck.ts):
	// the fake worker answers worker_version with a different value (`staleWorker`), so about 1.5 s
	// after the popup rendered the red notice comes up. Every shot is its own page load (the check
	// runs once per load); every other state here has a worker that answers the right version and
	// shows no notice. dpr 1
	{name: 'notice-worker-stale', staleWorker: true, layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		keepNotices: true, freezeClock: true, barAt: 0.1}},
	{name: 'notice-undo-key', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{sel: '#session-s1 .icon.tabaction.delete'}, {keydown: 'z', ctrl: true}], scrollEnd: true}},
	// two Undo notices stacked: a move that empties "Tax 2029" (its tabs go to
	// "Conference reading"), then one saved tab deleted. The newest (the
	// delete) sits at the bottom with the key caps; Ctrl+Z (`-key`) undoes
	// it and leaves the move's notice. Bars held at the start. dpr 1
	{name: 'notice-stack', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {freshSessions: true,
		clicks: [{key: 27}, {sel: '#sessiontab_s2_0', ctrl: true}, {sel: '#sessiontab_s2_2', shift: true, button: 2},
			{drag: '#sessiontab_s2_2', over: '#session-s1 h3.windowTitle', drop: true}, {key: 27},
			{sel: '#sessiontab_s1_0', ctrl: true}, {sel: '.icon.windowaction.trash'}], freezeClock: true, scrollEnd: true}},
	{name: 'notice-stack-key', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {freshSessions: true,
		clicks: [{key: 27}, {sel: '#sessiontab_s2_0', ctrl: true}, {sel: '#sessiontab_s2_2', shift: true, button: 2},
			{drag: '#sessiontab_s2_2', over: '#session-s1 h3.windowTitle', drop: true}, {key: 27},
			{sel: '#sessiontab_s1_0', ctrl: true}, {sel: '.icon.windowaction.trash'}, {keydown: 'z', ctrl: true}], freezeClock: true, scrollEnd: true}},
	// saving selected open tabs as a saved window (src/helpers/sessions.ts):
	// Ctrl+click three tabs of "Work" and one of "Life", so the bottom bar shows
	// its "Save selected tabs" button lit. dpr 1, blocks + List, 800x600 and 380x900
	{name: 'save-sel', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{sel: '#tab-2', ctrl: true}, {sel: '#tab-4', ctrl: true}, {sel: '#tab-6', ctrl: true}, {sel: '#tab-11', ctrl: true}]}},
	// the same, then the button clicked: a new saved window named from its sites
	// is the first saved window (scrolled to it), the selection is cleared
	{name: 'save-sel-done', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{sel: '#tab-2', ctrl: true}, {sel: '#tab-4', ctrl: true}, {sel: '#tab-6', ctrl: true}, {sel: '#tab-11', ctrl: true}, {sel: '.icon.windowaction.save-tabs', optional: true}],
		scrollInto: '.window.session'}},
	// nothing selected: the button is dimmed
	{name: 'save-sel-none', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {}},
	// dragging a saved tab into an open window (src/helpers/openTabs.ts): the
	// second tab of "Conference reading" held over the third tab of "Research",
	// its right / bottom half, so the drop indicator shows there. dpr 1, blocks +
	// List, 800x600 and 380x900
	{name: 'saved-drag-over', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{drag: '#sessiontab_s1_1', over: '#tab-20'}], scrollInto: '#window-103'}},
	// the same, dropped: the saved tab opens after "Information overload" (the
	// fake worker opens it; every shot closes the copy the shot before opened)
	{name: 'saved-drag-drop', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{drag: '#sessiontab_s1_1', over: '#tab-20', drop: true}], scrollInto: '#window-103'}},
	// two saved tabs selected (Ctrl+click), the second one dragged in front of
	// "Browser extension": both open there, in their saved order
	{name: 'saved-drag-sel', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{sel: '#sessiontab_s1_1', ctrl: true}, {sel: '#sessiontab_s1_3', ctrl: true}, {drag: '#sessiontab_s1_3', over: '#tab-22', side: 'before', drop: true}]}},
	// the drag image of a several-tab drag (src/popup/dragImage.ts), shown
	// where the pointer is (`image`): two saved tabs selected, the second held
	// over the third tab of "Work": two stacked tiles, "Lofi beats" in front,
	// and "2 tabs" under them (icon tiles only, sized as the layout's tabs,
	// except in List). dpr 1, all four layouts, 800x600 and 380x900
	{name: 'drag-stack-saved', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{key: 27}, {sel: '#sessiontab_s1_1', ctrl: true}, {sel: '#sessiontab_s1_3', ctrl: true}, {drag: '#sessiontab_s1_3', over: '#tab-4', side: 'before', image: true}]}},
	// three open tabs selected (two windows), the last held over the title of
	// "Tax 2029": three stacked tiles, "Browser extension" in front, "3 tabs"
	{name: 'drag-stack-open', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{key: 27}, {sel: '#tab-2', ctrl: true}, {sel: '#tab-6', ctrl: true}, {sel: '#tab-22', ctrl: true}, {drag: '#tab-22', over: '#session-s2 h3.windowTitle', image: true}], scrollEnd: true}},
	// reordering saved windows (src/popup/sessionOrder.ts): the card of "Tax 2029"
	// dragged by its edge (not by a tab or an icon) and held over the left / top
	// quarter of "Conference reading": the dragged card fades, the drop marker
	// shows in the gap before the target (left of it while the grid has more
	// than one column, above it otherwise). dpr 1, every layout, 800x600 and 380x900
	{name: 'saved-order-over', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{drag: '#session-s2', over: '#session-s1', side: 'before'}], scrollEnd: true}},
	// the same, dropped: "Tax 2029" is listed first (the order is stored; later
	// shots on the page drop it where it already is)
	{name: 'saved-order-drop', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{drag: '#session-s2', over: '#session-s1', side: 'before', drop: true}], scrollEnd: true}},
	// "Conference reading" held over the left / top quarter of "Tax 2029", where
	// it already is (right before it): no marker, a drop would change nothing
	{name: 'saved-order-noop', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{drag: '#session-s1', over: '#session-s2', side: 'before'}], scrollEnd: true}},
	// reordering saved tabs (src/popup/savedMove.ts). The tabs are picked by
	// their title (data-hover), not by id: an id carries the stored index, which
	// a move renumbers, and the drop states run once per theme and layout on one
	// page (the second run drops a tab where it already is: no change).
	// "Lofi beats" held over the left / top quarter of "Tab (interface)" in the
	// same saved window: the drop marker shows before it. dpr 1, blocks + List,
	// 800x600 and 380x900
	{name: 'saved-reorder-over', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{drag: '#session-s1 .tab[data-hover^="Lofi"]', over: '#session-s1 .tab[data-hover^="Tab (interface)"]', side: 'before'}], scrollInto: '#session-s1'}},
	// the same, dropped: "Conference reading" reads Hacker News, Lofi beats,
	// Tab (interface), react - npm
	{name: 'saved-reorder-drop', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{drag: '#session-s1 .tab[data-hover^="Lofi"]', over: '#session-s1 .tab[data-hover^="Tab (interface)"]', side: 'before', drop: true}], scrollInto: '#session-s1'}},
	// "Inbox (3)" of "Tax 2029" held over the left / top quarter of "react -
	// npm" in "Conference reading": the marker shows there
	{name: 'saved-move-over', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{drag: '.session .tab[data-hover^="Inbox"]', over: '#session-s1 .tab[data-hover^="react - npm"]', side: 'before'}], scrollEnd: true}},
	// the same, dropped: it moves out of "Tax 2029" (two tabs left) into
	// "Conference reading" (five tabs), before "react - npm"
	{name: 'saved-move-drop', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{drag: '.session .tab[data-hover^="Inbox"]', over: '#session-s1 .tab[data-hover^="react - npm"]', side: 'before', drop: true}], scrollEnd: true}},
	// "Hacker News" held over the title of "Tax 2029" (the card, not a tab):
	// the card is outlined, the tab would go at its end
	{name: 'saved-move-card-over', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{drag: '.session .tab[data-hover^="Hacker News"]', over: '#session-s2 h3.windowTitle'}], scrollEnd: true}},
	{name: 'saved-move-card-drop', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{drag: '.session .tab[data-hover^="Hacker News"]', over: '#session-s2 h3.windowTitle', drop: true}], scrollEnd: true}},
	// two saved tabs selected (Escape first: the page keeps the selection from
	// the run before), the second dragged onto "Tax 2029": both move to its end,
	// in their order, and stay selected there
	{name: 'saved-move-sel', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{key: 27}, {sel: '.session .tab[data-hover^="Tab (interface)"]', ctrl: true}, {sel: '.session .tab[data-hover^="react - npm"]', ctrl: true},
			{drag: '.session .tab[data-hover^="react - npm"]', over: '#session-s2 h3.windowTitle', drop: true}], scrollEnd: true}},
	// every tab of "Tax 2029" selected (Ctrl+click the first, Shift+right-click
	// the last) and dragged onto the title of "Conference reading": they move
	// there, "Tax 2029" is left empty and removed, and the Undo notice offers to
	// take the move back (src/popup/moveUndo.ts). From the fixture's saved
	// windows each time; the clock is frozen so the bar stays full. dpr 1,
	// blocks + List, 800x600 and 380x900
	{name: 'saved-move-empty', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {freshSessions: true,
		clicks: [{key: 27}, {sel: '#sessiontab_s2_0', ctrl: true}, {sel: '#sessiontab_s2_2', shift: true, button: 2},
			{drag: '#sessiontab_s2_2', over: '#session-s1 h3.windowTitle', drop: true}], freezeClock: true, scrollEnd: true}},
	// the same, then Undo: "Tax 2029" is back with its name and colour, and
	// "Conference reading" has its four tabs again
	{name: 'saved-move-empty-undo', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {freshSessions: true,
		clicks: [{key: 27}, {sel: '#sessiontab_s2_0', ctrl: true}, {sel: '#sessiontab_s2_2', shift: true, button: 2},
			{drag: '#sessiontab_s2_2', over: '#session-s1 h3.windowTitle', drop: true}, {sel: '.notice.undo .notice-undo'}], scrollEnd: true}},
	// "Conference reading" with its tabs changed 3 hours ago: its card says
	// "saved 3 hours ago" (the time of the change), "Tax 2029" still "saved 3
	// weeks ago". dpr 1, blocks + List, 800x600 and 380x900
	{name: 'saved-updated-look', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {savedUpdated: {id: 's1', ago: 3 * 3600e3}, scrollEnd: true}},
	// adding open tabs to a saved window (src/popup/savedAdd.ts): copies go in,
	// the open tabs stay open. Every add grows the saved window, so these states
	// start from the fixture's saved windows again (`freshSessions`).
	// "Calendar - Week of Sep 28" of "Life" held over the left / top quarter of
	// "react - npm" in "Conference reading": the marker shows there. dpr 1,
	// blocks + List, 800x600 and 380x900
	{name: 'saved-add-over', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {freshSessions: true,
		clicks: [{key: 27}, {drag: '#tab-14', over: '#session-s1 .tab[data-hover^="react - npm"]', side: 'before'}], scrollInto: '#session-s1'}},
	// the same, dropped: "Conference reading" holds a copy before "react - npm"
	// (five tabs), "Life" still has its Calendar tab
	{name: 'saved-add-drop', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {freshSessions: true,
		clicks: [{key: 27}, {drag: '#tab-14', over: '#session-s1 .tab[data-hover^="react - npm"]', side: 'before', drop: true}], scrollInto: '#session-s1'}},
	// "r/webdev" held over the title of "Tax 2029" (the card, not a tab): the
	// card is outlined, the copy would go at its end
	{name: 'saved-add-card-over', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {freshSessions: true,
		clicks: [{key: 27}, {drag: '#tab-13', over: '#session-s2 h3.windowTitle'}], scrollEnd: true}},
	{name: 'saved-add-card-drop', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {freshSessions: true,
		clicks: [{key: 27}, {drag: '#tab-13', over: '#session-s2 h3.windowTitle', drop: true}], scrollEnd: true}},
	// two open tabs selected ("Sprint board" of "Work", "Browser extension" of
	// "Research"), the second dragged onto "Tax 2029": both are copied to its
	// end, in the order the popup lists them, and the selection is done with
	{name: 'saved-add-sel', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {freshSessions: true,
		clicks: [{key: 27}, {sel: '#tab-6', ctrl: true}, {sel: '#tab-22', ctrl: true},
			{drag: '#tab-22', over: '#session-s2 h3.windowTitle', drop: true}], scrollEnd: true}},
	// a saved window that was the focused window when it was saved (its stored
	// windowsInfo says focused, with the id of the focused open window "Work"):
	// it must not look like the active window. dpr 1, blocks + List, 800x600
	{name: 'saved-focused', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {savedFocused: 's1', scrollInto: '#session-s1'}},
	// the foot of the window list: the last open window above the "Saved
	// windows" divider and both saved windows under it, to compare how the two
	// kinds of card look (css/components/session.css). dpr 1, every layout,
	// 800x600 and 380x900
	{name: 'saved-look', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], apply: {scrollEnd: true}},
	// searching with saved windows (src/popup/searchSaved.ts): "google" matches
	// open tabs and two tabs of "Tax 2029"; "Conference reading" has none, so its
	// tabs fade. The saved windows are scrolled into view. dpr 1, every layout,
	// 800x600 and 380x900
	{name: 'search-saved', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], apply: {search: 'google', scrollEnd: true}},
	// the same with "Hide non-matching tabs" on: "react" leaves one tab of
	// "Conference reading" and hides "Tax 2029" (and the rest of the card)
	{name: 'search-saved-hide', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], apply: {search: 'react', store: {'filter-tabs': true}, scrollEnd: true}},
	// hide on, nothing saved matches: the "Saved windows" divider goes too
	{name: 'search-saved-none', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {search: 'github', store: {'filter-tabs': true}, scrollEnd: true}},
	// selected tabs are always shown (src/popup/selectedShown.ts): "github" matches
	// three tabs of "Work"; Ctrl+click the MDN and Notion tabs of "Work" and the
	// Lofi tab of "Life" (all faded), then turn "Hide non-matching tabs" on. The
	// three stay on screen, faded and selected, "Life" with them; "Research" (no
	// selected tab) goes. Before this rule they hid with the filter. The clicks
	// skip what is set already, so the second theme (same page) starts the same.
	// dpr 1, blocks + List, 800x600 and 380x900
	{name: 'showsel', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		search: 'github', store: {'filter-tabs': false},
		clicks: [{sel: '#tab-3:not(.selected)', ctrl: true, optional: true}, {sel: '#tab-6:not(.selected)', ctrl: true, optional: true},
			{sel: '#tab-11:not(.selected)', ctrl: true, optional: true}, {sel: '.icon.windowaction.filter:not(.enabled)', optional: true}]}},
	// the same on saved windows: "react" matches one tab of "Conference reading";
	// the Wikipedia tab of it and the Gmail tab of "Tax 2029" (which the filter
	// would hide whole) are selected, then the filter goes on
	{name: 'showsel-saved', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		search: 'react', store: {'filter-tabs': false}, scrollEnd: true,
		clicks: [{sel: '#sessiontab_s1_1:not(.selected)', ctrl: true, optional: true}, {sel: '#sessiontab_s2_1:not(.selected)', ctrl: true, optional: true},
			{sel: '.icon.windowaction.filter:not(.enabled)', optional: true}]}},
	// Highlight Duplicates with saved windows around: they are not part of it
	{name: 'dup-saved', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {dup: true, scrollEnd: true}},
	// s: searches saved windows only (src/popup/search.ts): "s:google" fades every
	// open tab and the saved tabs without the word; with hide on, the open
	// windows hide too; a bare "s:" keeps every saved tab and hides all open ones
	{name: 'ssearch', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], apply: {search: 's:google', scrollEnd: true}},
	{name: 'ssearch-hide', layouts: LAYOUTS, scaleLayouts: [], widths: ['800x600', '380x900'], apply: {search: 's:react', store: {'filter-tabs': true}, scrollEnd: true}},
	{name: 'ssearch-bare', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {search: 's:', store: {'filter-tabs': true}, scrollEnd: true}},
	// combined with a minus: every saved tab without "google"
	{name: 'ssearch-combo', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {search: 's: -google', store: {'filter-tabs': true}, scrollEnd: true}},
	// s: is a scope prefix: s:u:google looks at saved urls only, s:t:inbox at saved titles only
	{name: 'ssearch-nested', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {search: 's:u:google', scrollEnd: true}},
	{name: 'ssearch-nested-title', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {search: 's:t:inbox', store: {'filter-tabs': true}, scrollEnd: true}},
	// a query of only -s: shows the open windows, selects nothing ("N tabs in M open windows");
	// -s:u:google selects the open tabs with google in the url and hides the saved ones
	{name: 'ssearch-excl', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {search: '-s:', store: {'filter-tabs': true}, scrollEnd: true}},
	{name: 'ssearch-excl-url', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {search: '-s:u:google', store: {'filter-tabs': true}, scrollEnd: true}},
	// -s: is the open-tabs scope, the mirror of s: (src/popup/search.ts): "-s:google" matches and
	// selects only the open tabs with google; saved tabs never match and hide with the filter on
	{name: 'ssearch-open', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {search: '-s:google', store: {'filter-tabs': true}, scrollEnd: true}},
	// with saved windows switched off s: is plain text: "s:google" finds the text, saved windows are gone
	{name: 'ssearch-off', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {search: 's:google', store: {sessionsFeature: false}, scrollEnd: true}},
	// the arrows after a search: focus in the search box (which holds text), then
	// ArrowRight / ArrowDown twice; they walk the tabs and the one they are on has
	// the key-cursor ring (css/components/tab.css)
	{name: 'arrows-search', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {search: 'github', clicks: [{focus: '.searchBoxInput'}, {key: 39, ctrl: true}, {key: 39, ctrl: true}, {key: 40, ctrl: true}, {key: 40, ctrl: true}]}},
	// the keyboard cursor is not the selection (7.0, src/popup/arrowWalk.ts):
	// after the search the focus goes to the list, Right twice moves the ring
	// (the matches stay selected as the search left them), Space takes the
	// cursor tab out of the selection; Shift+Right twice from the active tab
	// selects it and the two tabs it lands on. In List Down instead of Right
	// (`listKey`), the key that walks the tabs there.
	// `escape`: each starts from no selection and no cursor, whatever the shot
	// before left
	{name: 'arrows-space', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {escape: true, search: 'github', clicks: [{focus: '.window-container'}, {key: 39, listKey: 40}, {key: 39, listKey: 40}, {key: 32}]}},
	// `arrows-escape-header`: Space selects two tabs by the cursor, Escape
	// clears them; the header is back to "N tabs in M windows" at once
	{name: 'arrows-escape-header', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {escape: true, clicks: [{focus: '.window-container'}, {key: 39, listKey: 40}, {key: 32}, {key: 39, listKey: 40}, {key: 32}, {key: 27}]}},
	{name: 'arrows-shift', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600'], apply: {escape: true, clicks: [{focus: '.window-container'}, {key: 39, listKey: 40, shift: true}, {key: 39, listKey: 40, shift: true}]}},
	// the search syntax help (hover the search box) with its s: rows; with saved windows
	// switched off the s: rows are not listed
	{name: 'search-help', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {}, searchHelp: true},
	{name: 'search-help-off', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {store: {sessionsFeature: false}}, searchHelp: true},
	// the header's theme button (System -> Light -> Dark) and the action buttons'
	// help in the hover card with its key caps (src/popup/actionHelp.ts). `themeSetting:
	// 'system'` stores the System theme and emulates prefers-color-scheme as the
	// theme axis says, so the System icon shows on a light and a dark page;
	// `hoverSel` moves the real mouse onto a button (scrolled into view), keeps
	// it there and waits for the card (hoverAt); `click: true` then clicks it
	// with the real mouse and waits for the card's new text (the file name's
	// theme is the one before the click); `mac` makes the page report a Mac
	// (navigator.platform, userAgentData), for the Mac key caps. A button the
	// build lacks (the theme button before it existed), or one the width hides
	// (the header's at 380x900), is left out: the shot is taken without the
	// hover. dpr 1, blocks, 800x600; a bottom bar button (help-keys-trash) and a
	// window's (help-window-close) at 380x900 too
	{name: 'header-theme-system', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {themeSetting: 'system'}},
	{name: 'header-theme-hover', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {}, hoverSel: '.icon.windowaction.theme'},
	{name: 'header-theme-system-hover', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {themeSetting: 'system'}, hoverSel: '.icon.windowaction.theme'},
	{name: 'header-theme-click', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {}, hoverSel: '.icon.windowaction.theme', click: true},
	{name: 'header-theme-nolinks', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {store: {supportLinks: false}}, hoverSel: '.icon.windowaction.theme'},
	{name: 'help-keys-trash', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {
		clicks: [{key: 27}, {sel: '#tab-2', ctrl: true}, {sel: '#tab-4', ctrl: true}]}, hoverSel: '.icon.windowaction.trash'},
	{name: 'help-keys-trash-mac', mac: true, layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{key: 27}, {sel: '#tab-2', ctrl: true}, {sel: '#tab-4', ctrl: true}]}, hoverSel: '.icon.windowaction.trash'},
	{name: 'help-keys-trash-saved', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{key: 27}, {sel: '#sessiontab_s1_1', ctrl: true}, {sel: '#sessiontab_s1_3', ctrl: true}]}, hoverSel: '.icon.windowaction.trash'},
	{name: 'help-keys-new', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {
		clicks: [{key: 27}, {sel: '#tab-2', ctrl: true}, {sel: '#tab-4', ctrl: true}]}, hoverSel: '.icon.windowaction.new'},
	{name: 'help-keys-new-empty', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {clicks: [{key: 27}]}, hoverSel: '.icon.windowaction.new'},
	{name: 'help-nokeys-trash', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {clicks: [{key: 27}]}, hoverSel: '.icon.windowaction.trash'},
	{name: 'help-window-close', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {clicks: [{key: 27}]}, hoverSel: '#window-101 .icon.tabaction.close'},
	{name: 'help-saved-delete', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {clicks: [{key: 27}]}, hoverSel: '#session-s1 .icon.tabaction.delete'},
	// refused drops show the browser's not-allowed cursor and no drop marker
	// (the cursor is the browser's own and cannot be shot; the marker can). The
	// window "Research" is made private (`incognito`), and "Information overload"
	// of it, a private tab, held over "(12) Home / X" of "Life": a normal
	// window takes no private tab, so no marker shows on the tab. Released
	// there, the browser delivers no drop, and the red notice says why. A
	// private saved window ("Tax 2029", `savedPrivate`) likewise takes no
	// normal tab: nothing is outlined or marked, the notice follows the
	// release. The notice's bar is held still. dpr 1, blocks + List, 800x600
	// and 380x900. These last in the list: the private saved window and the
	// private open window stay until a state sets them again
	{name: 'refused-open-over', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {incognito: [103],
		clicks: [{key: 27}, {drag: '#tab-20', over: '#tab-12'}], scrollInto: '#window-102'}},
	{name: 'refused-open-release', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {incognito: [103],
		clicks: [{key: 27}, {drag: '#tab-20', over: '#tab-12', drop: true}], freezeClock: true, barAt: 0.4, scrollInto: '#window-102'}},
	{name: 'refused-saved-over', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {savedPrivate: 's2',
		clicks: [{key: 27}, {drag: '#tab-14', over: '#session-s2 .tab[data-hover^="Inbox"]'}], scrollEnd: true}},
	{name: 'refused-saved-card-over', layouts: ['blocks'], scaleLayouts: [], widths: ['800x600'], apply: {savedPrivate: 's2',
		clicks: [{key: 27}, {drag: '#tab-14', over: '#session-s2 h3.windowTitle'}], scrollEnd: true}},
	{name: 'refused-saved-release', layouts: ['blocks', 'vertical'], scaleLayouts: [], widths: ['800x600', '380x900'], apply: {savedPrivate: 's2',
		clicks: [{key: 27}, {drag: '#tab-14', over: '#session-s2 .tab[data-hover^="Inbox"]', drop: true}], freezeClock: true, barAt: 0.4, scrollEnd: true}},
]

/**
 * The scale axis, modelled on how Chrome scales an extension popup.
 *   Browser zoom z:     deviceScaleFactor = z, CSS viewport = popup size / z
 *                       (the 800x600 popup at 125% lays out in 640x480 CSS px).
 *   OS display scale s: deviceScaleFactor = s, CSS viewport unchanged.
 * Both combine multiplicatively. What this cannot emulate: Chrome caps a popup
 * at 800x600 DIP, so at zoom > 100% the real popup cannot grow to fit the app's
 * 800 CSS px body. Here the viewport simply is size / z, and anything wider
 * than that overflows as it would inside the capped popup.
 *
 * Every scale is shot at 800x600; `narrow` adds 380x900 too.
 */
const SCALES = [
	{name: 'z110', os: 1, zoom: 1.1},
	{name: 'z125', os: 1, zoom: 1.25},
	{name: 'z150', os: 1, zoom: 1.5, narrow: true},
	{name: 'z175', os: 1, zoom: 1.75},
	{name: 'z200', os: 1, zoom: 2},
	{name: 'os125', os: 1.25, zoom: 1},
	{name: 'os150', os: 1.5, zoom: 1},
	{name: 'os200', os: 2, zoom: 1, narrow: true},
	{name: 'os150z125', os: 1.5, zoom: 1.25},
]
const DPR1 = {name: '', os: dpr, zoom: 1}

/**
 * Standalone pages from the same build. `ownTheme`: the theme is not forced
 * onto the page; the `theme` setting (and 6.x's `dark`; storage + the localStorage boot cache) is
 * seeded before load and the page has to apply it itself, so a page that
 * ignores the setting shows up as light in its dark shot. `scales`: also shot
 * at these scales (800x600 and, where the scale has `narrow`, 380x900).
 */
const PAGES = [
	{name: 'page-options', url: 'options.html', themes: THEMES},
	{name: 'page-changelog', url: 'changelog.html', themes: THEMES, ownTheme: true, scales: ['z150']},
	// the help page; `widths`: its own widths instead of WIDTHS (dpr 1 only)
	{name: 'page-documentation', url: 'documentation.html', themes: THEMES, ownTheme: true, widths: [
		{name: '380x900', w: 380, h: 900}, {name: '540x900', w: 540, h: 900}, {name: '800x600', w: 800, h: 600}, {name: '1280x800', w: 1280, h: 800}]},
]

// ------------------------------------------------------------------ browser
async function launch() {
	const puppeteer = (await import('puppeteer-core')).default
	const {existsSync, readdirSync} = await import('node:fs')
	const {homedir} = await import('node:os')
	// a pinned build from `npx @puppeteer/browsers install chrome@<version>`
	// (see README) wins over the system Chrome, which auto-updates
	const pinned = join(homedir(), '.cache', 'puppeteer', 'chrome')
	const pinnedExe = existsSync(pinned) ? readdirSync(pinned).sort().reverse().map((d) => [
		join(pinned, d, 'chrome-win64', 'chrome.exe'),
		join(pinned, d, 'chrome-linux64', 'chrome'),
		join(pinned, d, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
		join(pinned, d, 'chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
	]).flat() : []
	const candidates = [
		process.env.CHROME_PATH,
		...pinnedExe,
		'C:/Program Files/Google/Chrome/Application/chrome.exe',
		'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
		'/usr/bin/google-chrome',
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
	].filter(Boolean)
	const executablePath = candidates.find((p) => existsSync(p))
	if (!executablePath) throw new Error('no Chrome found; install Chrome, set CHROME_PATH, or see README "First-time setup"')
	return await launchBrowser(puppeteer, {headless: true, executablePath, args: BROWSER_ARGS, ...LAUNCH_EXTRA})
}
const BROWSER_ARGS = ['--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text', '--disable-features=PaintHolding']
// --scrollbars: puppeteer adds --hide-scrollbars by default, which leaves the
// page with no scrollbar at all (not even an overlay one), so the width a
// classic Windows scrollbar takes from `overflow-y: scroll` boxes is never seen
const LAUNCH_EXTRA = scrollbars ? {ignoreDefaultArgs: ['--hide-scrollbars']} : {}

// --ext-css: Chrome injects this stylesheet into every extension page (popup,
// options, changelog), ahead of the page's own sheets and unlayered. It is read
// off a real popup through CDP (CSS.getMatchedStylesForNode, origin
// "injected"); the family is the platform's UI font, this is the Windows one.
// Being unlayered it beats every rule in an @layer, so a body font that lives
// in a layer loses to it - which a plain web page (this harness without the
// flag) never shows. Prepended to <head>, so the page's unlayered rules still
// win by order, as they do over the real injected sheet.
const EXT_CSS = 'body{font-family:"Segoe UI",Tahoma,sans-serif;font-size:75%}'

// ------------------------------------------------------------------ helpers
const KILL_CARET = '*,*::before,*::after{caret-color:transparent !important}'

/** Resolves once nothing on the page is still settling. */
async function settle(page) {
	await page.evaluate(() => document.fonts.ready)
	await page.waitForFunction(
		() => Array.from(document.images).every((i) => i.complete) && !document.querySelector('.tab.enter'),
		{timeout: 20000, polling: 50},
	)
	await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
	await new Promise((r) => setTimeout(r, 120))
}

/** Applies a popup state absolutely: the result never depends on what came before. */
async function apply(page, {layout, dark, search = '', dup = false, recent = 0, overlay = null, scrollTo = null, store = {}, granted = true, optionalGroups = false, savedFocused = null, clicks = [], scrollInto = null, importFile = null, importInput = '#session_import', freezeClock = false, scrollEnd = false, typeName = null, pickColor = null, savedInfo = null, freshSessions = false, savedAuto = null, savedLong = false, rtl = false, afterWait = 0, quota = false, keepNotices = false, barAt = 0, noticeHover = false, savedUpdated = null, incognito = [], savedPrivate = null, themeSetting = null, escape = false}) {
	await page.evaluate(async (s) => {
		const q = (sel) => document.querySelector(sel)
		const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))

		// 0. notices from the state before: unfreeze the clock, no more refused
		// writes, take an Undo back and close the errors
		if (window.__realNow) { Date.now = window.__realNow; window.__realNow = null }
		window.__fakeQuota = !!s.quota
		if (!s.keepNotices) {
			q('.notice.undo .notice-undo')?.click()
			for (const x of document.querySelectorAll('.notice .notice-close')) x.click()
			await frame()
		}

		// 1. close whatever overlay is up, so the window container is reachable
		if (q('.window-colors')) { q('.window-colors h2.window-x')?.click(); await frame() }
		if (q('.options-window')) { q('.icon.windowaction.options')?.click(); await frame() }

		// 2. layout + theme (+ a state's own settings) through the same storage
		// the app reads; the fake system.display permission
		window.__fakeGranted = s.granted
		window.__fakeOptionalGroups = s.optionalGroups
		await window.__fake.storage.local.set({...s.store, layout: s.layout, dark: s.dark, theme: s.themeSetting || (s.dark ? 'dark' : 'light'), animations: false})
		await frame()

		// 2b. `escape`: the selection and the keyboard cursor are live state the
		// shot before (another layout or theme on the same page) leaves behind:
		// Escape clears them with the search, which step 3 then types again. Twice:
		// a hover card left open takes the first one
		if (s.escape) {
			for (let i = 0; i < 2; i++) {
				q('#root').dispatchEvent(new KeyboardEvent('keydown', {bubbles: true, cancelable: true, keyCode: 27, which: 27}))
				await frame()
			}
		}

		// 3. search text, through a real input event
		const input = q('.searchBoxInput')
		if (input && input.value !== s.search) {
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, s.search)
			input.dispatchEvent(new Event('input', {bubbles: true}))
			await frame()
		}

		// 4. Highlight Duplicates is live state, not a setting: toggle the button
		const dupBtn = q('.icon.windowaction.duplicates')
		if (dupBtn && dupBtn.classList.contains('enabled') !== s.dup) { dupBtn.click(); await frame() }
		const recentBtn = q('.icon.windowaction.recent')
		// older builds: an on/off button without data-level
		const level = () => +(q('.icon.windowaction.recent')?.dataset.level ?? (q('.icon.windowaction.recent.enabled') ? 1 : 0))
		for (let i = 0; recentBtn && level() !== s.recent && i < 4; i++) { q('.icon.windowaction.recent').click(); await frame() }

		// 4a. right-to-left names of both saved windows (the open windows' come
		// with the state's `fake` seed)
		if (s.rtl) {
			const {sessions} = await window.__fake.storage.local.get(['sessions'])
			Object.assign(sessions.s1, {customName: true, name: 'חלון שמור עם שם ארוך מאוד שלא נכנס בכותרת של החלון גם כשהוא רחב, והסוף שלו כאן'})
			Object.assign(sessions.s2, {customName: true, name: 'مس'})
			await window.__fake.storage.local.set({sessions})
			await frame()
		}

		// 4b. long names of their own (a sentence; a long run with no spaces), so the
		// title is wider than the card in every layout; set before the overlay opens
		if (s.savedLong) {
			const {sessions} = await window.__fake.storage.local.get(['sessions'])
			Object.assign(sessions.s1, {customName: true, name: 'Conference reading list for the quarterly planning review in Berlin and Lisbon, to finish before the end of October'})
			Object.assign(sessions.s2, {customName: true, name: 'Tax-2029-filing-documents-and-receipts-for-the-accountant'})
			await window.__fake.storage.local.set({sessions})
			await frame()
		}

		// 5. open the requested overlay
		if (s.overlay === 'options') { q('.icon.windowaction.options')?.click(); await frame() }
		if (s.overlay === 'colors') { q('.icon.tabaction.colors')?.click(); await frame() }
		// the same screen on the saved window "Conference reading"
		if (s.overlay === 'session-colors') { q('#session-s1 .icon.tabaction.colors')?.click(); await frame() }
		// ... opened from the saved window's title, as the open window's title does
		if (s.overlay === 'session-title') { q('#session-s1 .windowName')?.click(); await frame() }
		if (s.overlay === 'session-title-s2') { q('#session-s2 .windowName')?.click(); await frame() }
		// a name typed into it, a colour picked (which writes and closes it)
		if (s.typeName !== null) {
			const input = q('.window-name-input')
			if (!input) throw new Error('no .window-name-input')
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, s.typeName)
			input.dispatchEvent(new Event('input', {bubbles: true}))
			await new Promise((r) => setTimeout(r, 450))
			await frame()
		}
		if (s.pickColor) {
			const sw = q('.colors-box .icon.' + s.pickColor)
			if (!sw) throw new Error('no colour ' + s.pickColor)
			sw.click()
			await frame()
		}

		// 6. no scroll offset, no focus ring, no caret
		document.querySelectorAll('.window-container, #root').forEach((e) => { e.scrollTop = 0; e.scrollLeft = 0 })
		document.documentElement.scrollTop = 0
		if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur()

		// 7. a saved window stored as the focused window, with the id of the
		// focused open window (the first in windowAge)
		if (s.savedFocused) {
			const {sessions, windowAge} = await window.__fake.storage.local.get(['sessions', 'windowAge'])
			const info = sessions[s.savedFocused].windowsInfo
			Object.assign(info, {focused: true, id: windowAge[0]})
			await window.__fake.storage.local.set({sessions})
			await frame()
		}
		// 7b. a saved window's stored windowsInfo changed (its state, bounds)
		if (s.savedInfo) {
			const {sessions} = await window.__fake.storage.local.get(['sessions'])
			Object.assign(sessions[s.savedInfo.id].windowsInfo, s.savedInfo.info)
			await window.__fake.storage.local.set({sessions})
			await frame()
		}

		// 7b2. a saved window without a name of its own: customName false and a
		// name stored when it was saved, that the automatic naming no longer makes
		if (s.savedAuto) {
			const {sessions} = await window.__fake.storage.local.get(['sessions'])
			Object.assign(sessions[s.savedAuto], {customName: false, name: 'Stale name from save time'})
			await window.__fake.storage.local.set({sessions})
			await frame()
		}

		// 7b'. a saved window whose tabs changed `ago` ms before now (`updated`)
		if (s.savedUpdated) {
			const {sessions} = await window.__fake.storage.local.get(['sessions'])
			sessions[s.savedUpdated.id].updated = Date.now() - s.savedUpdated.ago
			await window.__fake.storage.local.set({sessions})
			await frame()
		}

		// 7b3. a saved window that is private (its tabs too), and the open
		// windows `incognito` lists made private (the popup reads them again when
		// the window order is written); none after a state that had some
		if (s.savedPrivate) {
			// (from the saved windows as the page started, as `freshSessions` does)
			await window.__fake.storage.local.set({sessions: window.__fake.sessions})
			const {sessions} = await window.__fake.storage.local.get(['sessions'])
			const one = sessions[s.savedPrivate]
			one.incognito = true
			one.windowsInfo.incognito = true
			for (const t of one.tabs) t.incognito = true
			await window.__fake.storage.local.set({sessions})
			await frame()
		}
		if (JSON.stringify(window.__fakeIncognito || []) !== JSON.stringify(s.incognito)) {
			window.__fakeIncognito = s.incognito
			const {windowAge} = await window.__fake.storage.local.get(['windowAge'])
			await window.__fake.storage.local.set({windowAge})
			for (let i = 0; i < 3; i++) await frame()
		}

		// 7c. the saved windows as the page started (states that add to them)
		if (s.freshSessions) {
			await window.__fake.storage.local.set({sessions: window.__fake.sessions})
			for (let i = 0; i < 3; i++) await frame()
		}

		// 8. clicks with modifiers, as the user makes them: a left click is a
		// click event, any other button a mousedown (Tab.tsx onMouseDown)
		for (const c of s.clicks) {
			if (c.keydown) {
				// a key typed anywhere on the page (Ctrl+Z reaches the document)
				document.body.dispatchEvent(new KeyboardEvent('keydown', {bubbles: true, cancelable: true, key: c.keydown, ctrlKey: !!c.ctrl, metaKey: !!c.meta}))
				for (let i = 0; i < 4; i++) await frame()
				continue
			}
			if (c.focus) {
				// the keyboard focus goes to an element (the search box, as after typing)
				q(c.focus).focus()
				continue
			}
			if (c.key) {
				// a key press on the list, as the root's onKeyDown sees it;
				// `listKey`: the key pressed instead in the List layout (vertical),
				// whose tabs run down the page (Down where the others take Right)
				const code = s.layout === 'vertical' && c.listKey ? c.listKey : c.key
				q('#root').dispatchEvent(new KeyboardEvent('keydown', {bubbles: true, cancelable: true, keyCode: code, which: code, ctrlKey: !!c.ctrl, metaKey: !!c.meta, shiftKey: !!c.shift}))
				await frame()
				continue
			}
			if (c.drag) {
				// a drag from `drag` onto `over`, as the html5 events arrive: dragstart
				// on the source, dragenter + dragover on the target at its left / top
				// quarter (`side: 'before'`) or right / bottom quarter (else), then,
				// with `drop`, drop on the target and dragend on the source
				const src = q(c.drag), dst = q(c.over)
				if ((!src || !dst) && c.optional) continue
				if (!src || !dst) throw new Error('nothing to drag at ' + c.drag + ' / ' + c.over)
				const dt = new DataTransfer()
				// a DataTransfer made by a script ignores dropEffect; this one keeps what
				// the page sets, as the browser's does (it starts each event at a
				// default effect, here move)
				let effect = 'move'
				Object.defineProperty(dt, 'dropEffect', {get: () => effect, set: (v) => { effect = v }, configurable: true})
				const ev = (type, xy = {}) => new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer: dt, ...xy})
				// `image`: the drag image the page hands setDragImage (it lives off
				// screen for a moment, the browser draws it under the pointer) is
				// copied and shown where the pointer is, held at the same point
				let image = null
				if (c.image) {
					for (const old of document.querySelectorAll('.harness-drag-image')) old.remove()
					dt.setDragImage = (el, x, y) => { image = {el: el.cloneNode(true), x, y} }
				}
				src.dispatchEvent(ev('dragstart'))
				await frame()
				// measured after dragstart: its re-render may move things
				dst.scrollIntoView({block: 'nearest', inline: 'nearest'})
				const r = dst.getBoundingClientRect()
				const f = c.side === 'before' ? 0.25 : 0.75
				const at = {clientX: r.left + r.width * f, clientY: r.top + r.height * f}
				effect = 'move'
				dst.dispatchEvent(ev('dragenter', at))
				effect = 'move'
				// the browser delivers a drop only where the last dragover was
				// accepted (preventDefault) with an effect other than none; the
				// page's dropEffect lands on the one DataTransfer
				const over = ev('dragover', at)
				dst.dispatchEvent(over)
				const accepted = over.defaultPrevented && effect !== 'none'
				if (c.image) {
					if (!image) throw new Error('no drag image set for ' + c.drag)
					image.el.classList.add('harness-drag-image')
					image.el.style.left = (at.clientX - image.x) + 'px'
					image.el.style.top = (at.clientY - image.y) + 'px'
					document.body.append(image.el)
				}
				await frame()
				if (c.drop) {
					if (accepted) dst.dispatchEvent(ev('drop', at))
					src.dispatchEvent(ev('dragend'))
					// the popup waits for the (fake) worker, then reads the tabs again
					await new Promise((r) => setTimeout(r, 300))
					await frame()
				}
				continue
			}
			const el = q(c.sel)
			if (!el && c.optional) continue
			if (!el) throw new Error('nothing to click at ' + c.sel)
			const init = {bubbles: true, cancelable: true, button: c.button || 0, ctrlKey: !!c.ctrl, shiftKey: !!c.shift}
			el.dispatchEvent(new MouseEvent(c.button ? 'mousedown' : 'click', init))
			await frame()
		}
		// 9. a file chosen in the options' session import (needs overlay options); importInput picks another file input, e.g. the settings import
		if (s.importFile) {
			const input = q(s.importInput)
			if (!input) throw new Error('no ' + s.importInput)
			const dt = new DataTransfer()
			dt.items.add(new File([s.importFile], 'backup.json', {type: 'application/json'}))
			input.files = dt.files
			input.dispatchEvent(new Event('change', {bubbles: true}))
			for (let i = 0; i < 20; i++) await frame()
		}
		// 10. a still countdown: Date.now stops where it is (the notice reads it)
		if (s.freezeClock) {
			await frame()
			const t = Date.now()
			window.__realNow = Date.now
			Date.now = () => t
			await frame()
			// the mouse over a notice (React sees it as a mouseover)
			if (s.noticeHover) {
				for (const n of document.querySelectorAll('.notice')) n.dispatchEvent(new MouseEvent('mouseover', {bubbles: true, relatedTarget: document.body}))
				await frame()
			}
			// the notices' bars stand still, `barAt` of the way drained
			for (const a of document.getAnimations()) {
				if (a.animationName !== 'notice-drain') continue
				a.pause()
				a.currentTime = s.barAt * Number(a.effect.getTiming().duration)
			}
		}
		if (s.scrollInto) q(s.scrollInto)?.scrollIntoView({block: 'nearest', inline: 'nearest'})
		// the app's own timers (the scroll back to an edited saved window)
		if (s.afterWait) await new Promise((r) => setTimeout(r, s.afterWait))
		// the list scrolled to its very end: the padding the notice makes room with shows
		if (s.scrollEnd) { const c = q('.window-container'); if (c) c.scrollTop = c.scrollHeight }
	}, {layout, dark, search, dup, recent, overlay, store, granted, optionalGroups, savedFocused, clicks, scrollInto, importFile, importInput, freezeClock, scrollEnd, typeName, pickColor, savedInfo, freshSessions, savedAuto, savedLong, rtl, afterWait, quota, keepNotices, barAt, noticeHover, savedUpdated, incognito, savedPrivate, themeSetting, escape})
	await settle(page)
	// 7. scroll the options box headed `scrollTo` to the top of its scroller
	if (scrollTo) {
		await page.evaluate((title) => {
			const h = Array.from(document.querySelectorAll('.optionsBox h4')).find((e) => e.textContent.trim() === title)
			if (!h) throw new Error('no options box headed ' + JSON.stringify(title))
			h.closest('.optionsBox').scrollIntoView({block: 'start', inline: 'nearest'})
		}, scrollTo)
		await settle(page)
	}
	// blur again: React may have re-focused the root while re-rendering
	await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur() })
}

/**
 * Moves the real mouse onto the switch of the option labelled `label`, then in
 * small steps down onto that option's description text and around inside it.
 */
async function hoverOption(page, label) {
	const at = await page.evaluate((label) => {
		const box = Array.from(document.querySelectorAll('.toggle-box')).find((b) => b.querySelector(':scope > .textlabel')?.textContent.trim() === label)
		if (!box) throw new Error('no option labelled ' + JSON.stringify(label))
		const c = (el) => { const r = el.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height} }
		return {sw: c(box.querySelector('.toggle')), desc: c(box.querySelector('.option-description'))}
	}, label)
	await page.mouse.move(1, 1)
	await page.mouse.move(at.sw.x, at.sw.y, {steps: 4})
	await settle(page)
	await page.mouse.move(at.desc.x - at.desc.w / 4, at.desc.y, {steps: 8})
	await page.mouse.move(at.desc.x + at.desc.w / 4, at.desc.y - at.desc.h / 4, {steps: 8})
	await settle(page)
	await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur() })
}

/**
 * Moves the real mouse onto the action button `selector` (scrolled into view)
 * and keeps it there: the hover card opens with the button's help
 * (src/popup/actionHelp.ts), as for a tab in hoverStats. With `click`, then
 * clicks it with the real mouse: the card stays and its text changes in place
 * (waited for). False when there is no such button on screen (a build without
 * it, or a width that hides it); a build whose buttons have no card (the help
 * was in the header then) is shot without waiting for one.
 */
async function hoverAt(page, selector, click = false) {
	const at = await page.evaluate((sel) => {
		const el = document.querySelector(sel)
		if (!el || el.offsetParent === null) return null
		el.scrollIntoView({block: 'nearest', inline: 'nearest'})
		const r = el.getBoundingClientRect()
		return {x: r.left + r.width / 2, y: r.top + r.height / 2, card: el.hasAttribute('data-help')}
	}, selector)
	if (!at) return false
	await page.mouse.move(1, 1)
	await page.waitForFunction(() => !document.querySelector('.stats-card.shown'), {timeout: 5000})
	await page.mouse.move(at.x, at.y, {steps: 4})
	if (at.card) await page.waitForSelector('.stats-card.action.shown', {timeout: 5000})
	if (click) {
		const before = await page.evaluate(() => document.querySelector('.stats-card.action')?.textContent || '')
		await page.mouse.click(at.x, at.y)
		if (at.card) await page.waitForFunction((b) => {
			const card = document.querySelector('.stats-card.action.shown')
			return card && card.textContent !== b
		}, {timeout: 5000}, before)
	}
	await settle(page)
	await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur() })
	return true
}

/** Moves the real mouse onto the search box and waits for its help panel (css/components/search.css). */
async function hoverSearchHelp(page) {
	const at = await page.evaluate(() => {
		const r = document.querySelector('.search-help-icon').getBoundingClientRect()
		return {x: r.left + r.width / 2, y: r.top + r.height / 2}
	})
	await page.mouse.move(1, 1)
	await page.mouse.move(at.x, at.y, {steps: 4})
	await page.waitForFunction(() => getComputedStyle(document.querySelector('.search-help')).visibility === 'visible', {timeout: 5000})
	await settle(page)
	await new Promise((r) => setTimeout(r, 300))
	await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur() })
}

/**
 * Moves the real mouse onto `selector` and keeps it there until the stats card
 * is open (and its async zoom line, for a tab, has arrived). False when the
 * element is not shown at all (the age label at the narrow width).
 */
async function hoverStats(page, selector) {
	const at = await page.evaluate((sel) => {
		const el = document.querySelector(sel)
		if (!el || el.offsetParent === null) return null
		el.scrollIntoView({block: 'nearest', inline: 'nearest'})
		const r = el.getBoundingClientRect()
		return {x: r.left + Math.min(r.width / 2, 20), y: r.top + r.height / 2}
	}, selector)
	if (!at) return false
	await page.mouse.move(1, 1)
	await page.waitForFunction(() => !document.querySelector('.stats-card.shown'), {timeout: 5000})
	await page.mouse.move(at.x, at.y, {steps: 4})
	await page.waitForSelector('.stats-card.shown', {timeout: 5000})
	// the async zoom line: only some tabs have one
	if (selector.startsWith('#tab-')) await page.waitForSelector('.stats-card .stats-line-zoom', {timeout: 1500}).catch(() => {})
	await settle(page)
	await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur() })
	return true
}

// --------------------------------------------------------------------- main
console.log('building app from the current css...')
const app = await buildApp({chrome})
// documentation.html is not in build-app.mjs: copy it and bundle its script here
{
	const {cpSync} = await import('node:fs')
	const {pathToFileURL} = await import('node:url')
	const repo = join(here, '..', '..')
	cpSync(join(repo, 'documentation.html'), join(app, 'documentation.html'))
	const esbuild = await import(pathToFileURL(join(repo, 'node_modules', 'esbuild', 'lib', 'main.js')).href)
	await esbuild.build({absWorkingDir: repo, entryPoints: {'popup/documentation': 'src/popup/documentation.ts'}, outdir: join(app, 'dist'), bundle: true, target: 'chrome110', minify: true, define: {IS_FIREFOX: String(!chrome), IS_CHROME: String(chrome)}, logLevel: 'warning'})
}

// emptied only when it holds nothing but earlier shots (scripts/outputDir.mjs)
if (!keep) {
	try { emptyToolDir('shots', OUT) } catch (error) { console.error(error.message); process.exit(2) }
}
mkdirSync(OUT, {recursive: true})

const {server, origin} = await serve()
const browser = await launch()
console.log('chrome:', await browser.version() + (extCss ? ' +ext-css' : '') + (scrollbars ? ' +scrollbars' : '') + (chrome ? ' +chrome-build' : ''))

let shot = 0, skipped = []
const want = (name) => !only || name.includes(only)

/** A fresh page in its own browser context; dispose of it with closePage(). */
async function newPage(size, scale = DPR1, seed = null, staleWorker = false, mac = false, fake = null) {
	const context = await browser.createBrowserContext()
	const page = await context.newPage()
	page.on('pageerror', (e) => console.log('  pageerror:', e.message))
	await page.setViewport({
		width: Math.round(size.w / scale.zoom),
		height: Math.round(size.keepHeight ? size.h : size.h / scale.zoom),
		deviceScaleFactor: scale.os * scale.zoom,
	})
	await page.emulateMediaFeatures([{name: 'prefers-reduced-motion', value: 'reduce'}])
	await page.evaluateOnNewDocument((css, ext) => {
		document.addEventListener('DOMContentLoaded', () => {
			const s = document.createElement('style')
			s.textContent = css
			document.head.appendChild(s)
			if (ext) {
				const e = document.createElement('style')
				e.textContent = ext
				document.head.prepend(e)
			}
		})
	}, KILL_CARET, extCss ? EXT_CSS : '')
	// the fake worker (fake-browser.js) answers worker_version with this instead of the version the popup requires
	if (staleWorker) await page.evaluateOnNewDocument(() => { window.__fakeWorkerVersion = 'built-before-the-worker-changed' })
	// a Mac, as the popup's isMacPlatform reads it (the key caps)
	if (mac) await page.evaluateOnNewDocument(() => {
		Object.defineProperty(Navigator.prototype, 'platform', {get: () => 'MacIntel'})
		Object.defineProperty(Navigator.prototype, 'userAgentData', {get: () => ({platform: 'macOS'})})
	})
	// a state's own tab titles and stored values, read by fake-browser.js on load
	if (fake) await page.evaluateOnNewDocument((f) => {
		window.__fakeTitles = f.titles || null
		window.__fakeGroups = f.groups || null
		window.__fakeSeed = {...(window.__fakeSeed || {}), ...(f.seed || {})}
	}, fake)
	if (seed) await page.evaluateOnNewDocument((s) => {
		window.__fakeSeed = s
		try { localStorage.setItem('tmpBootCache', JSON.stringify(s)) } catch {}
	}, seed)
	return page
}
const closePage = (page) => page.browserContext().close()

async function shoot(page, name) {
	const file = join(OUT, name + '.png')
	await page.screenshot({path: file, captureBeyondViewport: false})
	shot++
	if (shot % 10 === 0) console.log('  ' + shot + ' shots')
}

// ---- the task list and its pool ----
// Every unit of work is one page load in its own browser context, queued by
// shootPopup / shootPages and run afterwards by runTasks().
const tasks = []
/** Runs the tasks `n` at a time over the shared browser; the first failure stops the queue and is rethrown. */
async function runTasks(list, n) {
	let next = 0, failed = null
	const worker = async () => {
		while (!failed && next < list.length) {
			const task = list[next++]
			try { await task() } catch (e) { failed = failed || e }
		}
	}
	await Promise.all(Array.from({length: Math.max(1, Math.min(n, list.length))}, worker))
	if (failed) throw failed
}

// ---- the popup ----
// One fresh page load (in a fresh browser context) per (width, state). Some
// popup state is not a setting and does not get reset by re-applying the
// others - Highlight Duplicates leaves its count in the header bar - so a state
// must not inherit the page another state left behind. Themes and layouts are
// pure settings and are looped inside.
function shootPopup(scale, sizes, layoutsOf) {
	const suffix = scale.name ? '@' + scale.name : ''
	for (const size of sizes) {
		for (const state of STATES) {
			if (scale.name && state.scales && !state.scales.includes(scale.name)) continue
			if (state.widths && !state.widths.includes(size.name)) continue
			if (!!state.short !== !!size.keepHeight) continue
			if (state.chromeOnly && !chrome) continue
			const names = []
			for (const theme of state.themes || THEMES) for (const layout of layoutsOf(state)) names.push([theme, layout, `${state.name}-${layout}-${theme}-${size.name}${suffix}`])
			if (!names.some(([, , n]) => want(n))) continue

			// a state that needs its notice from a fresh load (staleWorker) gets one page per shot
			const groups = (state.staleWorker ? names.map((n) => [n]) : [names]).filter((g) => g.some(([, , n]) => want(n)))
			for (const group of groups) tasks.push(async () => {
				const fake = state.short ? {...(state.fake || {}), seed: {...(state.fake?.seed || {}), tabHeight: shortHeight}} : state.fake || null
				const page = await newPage(size, scale, null, !!state.staleWorker, !!state.mac, fake)
				try {
					await page.goto(origin + '/popup.html' + (state.short ? '?popup=true' : ''), {waitUntil: 'load'})
					await page.waitForFunction(() => document.querySelector('.searchBoxInput') && document.querySelectorAll('.window').length >= 3, {timeout: 20000})
					// warm-up: mounting every tab once resolves and caches every favicon tone,
					// so the first shot is not raced by the async icon classification
					await settle(page)
					await new Promise((r) => setTimeout(r, 900))
					// the out-of-date notice comes a moment after the first render
					if (state.staleWorker) await page.waitForSelector('.notice.error', {timeout: 10000})

					for (const [theme, layout, name] of group) {
						if (!want(name)) continue
						// the System theme follows the emulated preference
						if (state.apply.themeSetting === 'system') await page.emulateMediaFeatures([{name: 'prefers-reduced-motion', value: 'reduce'}, {name: 'prefers-color-scheme', value: theme}])
						await apply(page, {layout, dark: theme === 'dark', ...state.apply})
						// sanity: the overlay states must really be open, else skip
						if (state.apply.overlay === 'options' && !(await page.$('.options-window'))) { skipped.push(name + ' (options screen did not open)'); continue }
						const sessionOverlay = state.apply.overlay === 'session-colors' || (state.apply.overlay || '').startsWith('session-title')
						if (sessionOverlay && state.apply.pickColor && await page.$('.window-colors')) { skipped.push(name + ' (window colour screen did not close)'); continue }
						if (sessionOverlay && !state.apply.pickColor && !(await page.$('.window-colors'))) { skipped.push(name + ' (saved window colour screen did not open)'); continue }
						if (state.apply.overlay === 'colors' && !(await page.$('.window-colors'))) { skipped.push(name + ' (window colour screen did not open)'); continue }
						if (state.hover) await hoverOption(page, state.hover)
						if (state.searchHelp) await hoverSearchHelp(page)
						if (state.stats && !(await hoverStats(page, state.stats))) { skipped.push(name + ' (' + state.stats + ' not shown)'); continue }
						if (state.hoverSel && !(await hoverAt(page, state.hoverSel, !!state.click))) console.log('  ' + name + ': no ' + state.hoverSel + ', shot without the hover')
						await shoot(page, name)
						// the card closed again before the next theme's apply: an open card takes
						// its Escape (which then would not clear the selection the clicks make)
						if (state.hoverSel) {
							await page.mouse.move(1, 1)
							await page.waitForFunction(() => !document.querySelector('.stats-card.shown'), {timeout: 5000})
						}
					}
				} finally {
					await closePage(page)
				}
			})
		}
	}
}

if (scaleMode !== 'only') shootPopup(DPR1, WIDTHS, (st) => st.layouts)
if (scaleMode !== 'only') shootPopup(DPR1, SHORT(), (st) => st.layouts)

// ---- the standalone pages (dpr 1, plus the scales a page lists) ----
function shootPages(scale, sizes, defs) {
	const suffix = scale.name ? '@' + scale.name : ''
	for (const pageDef of defs) {
		for (const size of (!scale.name && pageDef.widths) || sizes) {
			for (const theme of pageDef.themes) {
				const name = `${pageDef.name}-na-${theme}-${size.name}${suffix}`
				if (!want(name)) continue
				const dark = theme === 'dark'
				tasks.push(async () => {
					const page = await newPage(size, scale, pageDef.ownTheme ? {dark, theme} : null)
					try {
						const res = await page.goto(origin + '/' + pageDef.url, {waitUntil: 'load'})
						if (!res || !res.ok()) { skipped.push(name + ' (' + pageDef.url + ' did not load)'); return }
						await page.evaluate((dark, force) => {
							if (force) {
								// the theme attribute src/helpers/theme.ts sets; the body/html class
								// is what the stylesheet keyed on before the css restructure
								document.documentElement.dataset.theme = dark ? 'dark' : 'light'
								document.body.classList.toggle('dark', dark)
								document.documentElement.classList.toggle('dark', dark)
							}
							if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur()
						}, dark, !pageDef.ownTheme)
						await settle(page)
						await new Promise((r) => setTimeout(r, 400))
						await shoot(page, name)
					} finally {
						await closePage(page)
					}
				})
			}
		}
	}
}
if (scaleMode !== 'only') shootPages(DPR1, WIDTHS, PAGES)

// ---- the scale axis (popup only) ----
if (scaleMode !== 'none') {
	const popup = WIDTHS.find((w) => w.name === '800x600')
	const narrow = WIDTHS.find((w) => w.name === '380x900')
	for (const scale of SCALES) {
		const sizes = scale.narrow ? [popup, narrow] : [popup]
		shootPopup(scale, sizes, (st) => st.scaleLayouts)
		if (scale.name === 'z150') shootPopup(scale, SHORT(), (st) => st.scaleLayouts)
		shootPages(scale, sizes, PAGES.filter((p) => p.scales?.includes(scale.name)))
	}
}

console.log(tasks.length + ' page loads, ' + Math.min(jobs, tasks.length || 1) + ' at a time')
try {
	await runTasks(tasks, jobs)
} finally {
	await browser.close()
	server.close()
}

console.log('\n' + shot + ' screenshots -> ' + OUT)
// tasks finish in any order; list the skips in a stable one
if (skipped.length) console.log('skipped:\n  ' + skipped.sort().join('\n  '))
