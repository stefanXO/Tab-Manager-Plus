"use strict";

import type {WindowTag} from "@helpers/windows";
import {getLocalStorageMap, serialized} from "@helpers/storage";
import * as S from "@strings";
import * as browser from 'webextension-polyfill';

// Firefox only, and only once the user allowed the optional "sessions"
// permission (the button in the window's name box, or the first Undo of a
// close): a window's name and color
// are also written into the window itself with sessions.setWindowValue.
// Firefox keeps them in its own session data, so a window that comes back
// after a restart, or is reopened from the history, still carries them, and
// cleanUp reads them back (reconcile's `tagged`) before it compares tabs.
// storage.local stays the place the popup reads from; this is a second copy
// that travels with the window. Chrome has no such API.
const NAME = "name";
const COLOR = "color";

// the sessions namespace only exists while the permission is held
export function canUseWindowValues() : boolean {
	return IS_FIREFOX && !!browser.sessions && typeof browser.sessions.setWindowValue === "function";
}

export async function readWindowTags(windowIds : number[]) : Promise<Map<number, WindowTag>> {
	const tags = new Map<number, WindowTag>();
	if (!canUseWindowValues()) return tags;
	for (const windowId of windowIds) {
		try {
			const name = await browser.sessions.getWindowValue(windowId, NAME);
			const color = await browser.sessions.getWindowValue(windowId, COLOR);
			const tag : WindowTag = {};
			if (typeof name === "string" && name) tag.name = name;
			if (typeof color === "string" && color) tag.color = color;
			if (tag.name || tag.color) tags.set(windowId, tag);
		} catch (e) {
			// closed since the caller listed it
		}
	}
	return tags;
}

async function put(windowId : number, key : string, value : string | undefined) {
	try {
		if (value) await browser.sessions.setWindowValue(windowId, key, value);
		else await browser.sessions.removeWindowValue(windowId, key);
	} catch (e) {
		// the window closed, or there was no value to remove
	}
}

// what the store holds for these windows, written into them; a window without
// a name or color loses a value it may still carry
export async function writeWindowTags(windowIds : number[], names : Map<number, string>, colors : Map<number, string>) {
	if (!canUseWindowValues()) return;
	for (const windowId of windowIds) {
		await put(windowId, NAME, names.get(windowId));
		await put(windowId, COLOR, colors.get(windowId));
	}
}

// the permission was just allowed: every open window gets what the store
// holds for it, so the next restart already finds it
export function writeAllWindowTags() : Promise<void> {
	return serialized(async function () {
		if (!canUseWindowValues()) return;
		const windows = await browser.windows.getAll();
		const ids : number[] = [];
		for (const w of windows) if (w.id !== undefined) ids.push(w.id);
		await writeWindowTags(ids, await getLocalStorageMap<number, string>(S.windowNames), await getLocalStorageMap<number, string>(S.windowColors));
	});
}

export function setupWindowValueListeners() {
	if (!IS_FIREFOX) return;
	browser.permissions.onAdded.addListener(function (added) {
		if (!(added.permissions || []).includes("sessions")) return;
		writeAllWindowTags().catch(function (e) {
			console.error(e);
		});
	});
}
