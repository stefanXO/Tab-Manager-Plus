"use strict";

// commands
export const reload_popup_controls = "reload_popup_controls";
export const update_tab_count = "update_tab_count";
export const discard_tabs = "discard_tabs";
export const move_tabs_to_window = "move_tabs_to_window";
export const focus_on_tab_and_window = "focus_on_tab_and_window";
export const focus_on_tab_and_window_delayed = "focus_on_tab_and_window_delayed";
export const focus_on_window = "focus_on_window";
export const focus_on_window_delayed = "focus_on_window_delayed";
export const set_window_color = "set_window_color";
export const set_window_name = "set_window_name";
export const create_window_with_tabs = "create_window_with_tabs";
export const create_window_with_session_tabs = "create_window_with_session_tabs";
export const restore_diagnostic = "restore_diagnostic";
export const worker_version = "worker_version";
export const close_tabs = "close_tabs";
export const open_saved_tabs = "open_saved_tabs";
export const undo_close = "undo_close";
export const undo_close_answered = "undo_close_answered";
// the Undo of a close whose page went with it: kept by the worker, taken by the next page
export const keep_close_undo = "keep_close_undo";
export const take_close_undo = "take_close_undo";
export const switch_to_previous_active_tab = "switch_to_previous_active_tab";
export const refresh_windows = "refresh_windows";
export const open_popout = "open_popout";

// context menues
export const open_in_own_tab = "open_in_own_tab";
export const open_popup = "open_popup";
export const open_in_own_window = "open_in_own_window";
export const open_sidebar = "open_sidebar";
export const sep1 = "sep1";
export const support_menu = "support_menu";
export const review = "review";
export const donate = "donate";
export const patron = "patron";
export const twitter = "twitter";
export const code_menu = "code_menu";
export const changelog = "changelog";
export const options = "options";
export const source = "source";
export const report = "report";
export const send = "send";

// storage keys
export const windowHashes = "windowHashes";
export const windowOrphaned = "windowOrphaned";
// per named or colored window: short tab hashes and its place (helpers/windows.ts WindowSketch)
export const windowSketches = "windowSketches";
export const windowLastActive = "windowLastActive";
// true while badges per tab or per window are set ("The icon counts: Per window"), so a restarted worker still takes them back
export const badgePerWindow = "badgePerWindow";
export const windowColors = "windowColors";
export const windowNames = "windowNames";
export const windowAge = "windowAge";
// the pop-out window's place and size of last time (helpers/popout.ts)
export const popoutBounds = "popoutBounds";
export const sessions = "sessions";
// true once the Undo of a close asked for the "sessions" permission (helpers/closeUndo.ts)
export const closeUndoAsked = "closeUndoAsked";
// storage.session: the Undo of a close whose page closed with it (helpers/closeUndo.ts PendingClose)
export const closeUndoPending = "closeUndoPending";