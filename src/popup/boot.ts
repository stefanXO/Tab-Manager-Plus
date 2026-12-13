"use strict";

import * as browser from 'webextension-polyfill';
import * as S from "@strings";
import {settingsFromStored, Settings, SETTING_READ_KEYS} from "@helpers/settings";
import {TabGroup, loadGroups, groupEvents, readCollapsed, groupsOnNow} from "@helpers/tabGroups";
import {LiveStorage, LiveMark} from "./liveStorage";

// Everything the first render needs, fetched in parallel before the popup
// mounts, so the first frame already shows the final layout, theme and every
// window with its name and color. Without this the popup painted an empty
// shell with default settings first and re-flowed when the real ones arrived.
//
// One storage read for all of it (the settings and FIRST_KEYS) and one
// windows query; a second read, started with them and not waited for, brings
// the saved windows, which are shown right after the first frame (they are
// mostly below the fold, and drawing them in the same pass made that frame
// later). What is read here is not read again while the popup is open:
// `live` follows storage.onChanged (./liveStorage.ts), and `changed` says
// whether the windows query has to be made again.
const FIRST_KEYS = [S.windowAge, S.windowLastActive, S.windowNames, S.windowColors] as const;
export const LIVE_KEYS = [S.windowAge, S.windowLastActive, S.windowNames, S.windowColors, S.sessions] as const;
export type LiveKey = typeof LIVE_KEYS[number];

export interface BootData {
	settings : Settings;
	windows : browser.Windows.Window[];
	// the browser's tab groups by id (empty without the tab groups API)
	tabGroups : Map<number, TabGroup>;
	// the tab groups are in use (the API is there and, if optional, the permission is granted)
	groupsOn : boolean;
	// the groups the user folded in the popup (storage.session)
	collapsed : Set<number>;
	// the window order, the last-active times and the windows' names and
	// colors, as storage has them now and from now on; of the saved windows
	// it knows whether they changed (the manager keeps them, savedWrites.ts)
	live : LiveStorage<LiveKey>;
	// taken before the reads below started
	mark : LiveMark<LiveKey>;
	// the stored saved windows ({}: none), or null when the read was refused
	// (logged); never rejects
	saved : Promise<unknown>;
	// Whether a tab or window event came in since the windows were asked
	// for. Called once, by the manager, when its own listeners are on: from
	// then on it hears of every change itself. Stops the watching.
	changed : () => boolean;
	// Whether a window was moved or resized since the windows were asked for
	// (Chrome; Firefox has no such event and answers false). Only the
	// "Position on screen" order reads the windows' places, so only the
	// manager in that order asks the windows again for it. Stops the watching.
	moved : () => boolean;
}

// the storage values the popup follows; its listener is on from here
export function startLive() : LiveStorage<LiveKey> {
	const live = new LiveStorage<LiveKey>(LIVE_KEYS);
	browser.storage.onChanged.addListener(live.onChanged);
	return live;
}

// the events after which the manager asks for the windows again
// (views/TabManager.tsx componentDidMount listens to the same ones)
function tabEvents() : { addListener : (fn : () => void) => void, removeListener : (fn : () => void) => void }[] {
	const t = browser.tabs, w = browser.windows;
	return [t.onCreated, t.onUpdated, t.onMoved, t.onRemoved, t.onReplaced, t.onDetached, t.onAttached, t.onActivated,
		w.onFocusChanged, w.onCreated, w.onRemoved, ...groupEvents()] as any[];
}

export async function fetchBootData(version : string, live : LiveStorage<LiveKey>) : Promise<BootData> {
	let dirty = false;
	const note = () => { dirty = true; };
	const events = tabEvents();
	for (const event of events) event.addListener(note);
	const changed = () => {
		for (const event of events) event.removeListener(note);
		return dirty;
	};
	let wasMoved = false;
	const noteMove = () => { wasMoved = true; };
	const bounds = (browser.windows as unknown as { onBoundsChanged? : { addListener(fn : () => void) : void, removeListener(fn : () => void) : void } }).onBoundsChanged;
	bounds?.addListener(noteMove);
	const moved = () => {
		bounds?.removeListener(noteMove);
		return wasMoved;
	};
	try {
		const mark = live.mark();
		const saved = browser.storage.local.get(S.sessions).then(
			(stored) => stored[S.sessions] ?? {},
			(e) => { console.error("the saved windows could not be read", e); return null; });
		const [stored, windows, { groupsOn, tabGroups }, collapsed] = await Promise.all([
			browser.storage.local.get([...SETTING_READ_KEYS, ...FIRST_KEYS]),
			browser.windows.getAll({ populate: true }),
			groupsOnNow().then(async (on) => ({ groupsOn: on, tabGroups: on ? await loadGroups() : new Map<number, TabGroup>() })),
			readCollapsed()
		]);
		live.take(stored, mark, FIRST_KEYS);
		const settings = await settingsFromStored(version, stored);
		return { settings, windows, tabGroups, groupsOn, collapsed, live, mark, saved, changed, moved };
	} catch (e) {
		// popup.tsx tries again: with new listeners
		changed();
		moved();
		throw e;
	}
}
