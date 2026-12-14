"use strict";

// Closing the empty new tab of a restored window (background/windows.ts).
// A restore creates a window, which comes with a new tab page, adds the saved
// tabs and then closes that page. Edge refuses to close its new tab page from
// an extension ("Cannot remove NTP tab.") until another tab of the window has
// been made active by the extension, also when a saved tab was created as the
// active one. So when the removal fails, one tab is made active and the
// removal repeated; which tab decides what the restored window opens on.
// Pure but for the injected tabs API, unit tested in tests/restoreActive.test.ts.

// a saved tab the restore opened: its id, and whether it was the active tab
// of the saved window
export interface RestoredTab {
	id : number;
	active : boolean;
}

// the three tab calls this needs (browser.tabs behind it, a fake in the tests)
export interface EmptyTabApi {
	remove(tabId : number) : Promise<unknown>;
	// the ids of the window's tabs, in tab order
	tabIds(windowId : number) : Promise<number[]>;
	activate(tabId : number) : Promise<unknown>;
}

// The tab a restored window shows, out of `open` (the window's tabs without
// the empty one, in tab order): the tab the saved window had active (the last
// one, should several be marked: creating a tab as active takes it from the
// one before). With none of them open (no tab was marked, or that tab could
// not be opened) the last tab, which is what Chrome shows after it closed the
// empty tab. undefined when `open` is empty.
export function tabToShow(restored : readonly RestoredTab[], open : readonly number[]) : number | undefined {
	for (let i = restored.length - 1; i >= 0; i--) {
		if (restored[i].active && open.includes(restored[i].id)) return restored[i].id;
	}
	return open.length > 0 ? open[open.length - 1] : undefined;
}

// Closes the empty tab; if the browser refuses, makes `tabToShow` active and
// tries again. A window whose only tab is the empty one keeps it. Failures are
// logged, never thrown: the restore goes on.
export async function closeEmptyTab(api : EmptyTabApi, emptyTab : number, windowId : number, restored : readonly RestoredTab[]) : Promise<void> {
	try {
		await api.remove(emptyTab);
		return;
	} catch (error) {
		console.error(error);
	}
	try {
		const open = (await api.tabIds(windowId)).filter((id) => id !== emptyTab);
		const show = tabToShow(restored, open);
		if (show === undefined) return;
		await api.activate(show);
		await api.remove(emptyTab);
	} catch (error) {
		console.error(error);
	}
}
