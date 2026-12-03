"use strict";

// "Limit Tabs Per Window": a new tab that takes its window over the limit is
// moved into a window of its own. Which tabs that is:
//   * The window counted is the one the tab is in. The worker used to ask for
//     the "current" window, which in a service worker is the focused one: a
//     new tab in a small window was thrown out because a bigger window had
//     the focus.
//   * A tab that arrives together with its window is left alone: the browser
//     reopening a closed window or restoring the last session. Those are not
//     new tabs, and the browser reports each of them as created. A window
//     counts as arriving for WINDOW_ARRIVAL_MS after it was created. Whether
//     the window or its tabs are reported first is the browser's business, so
//     a tab is asked about once when its event comes in and once more at its
//     turn.
//   * A tab that Tab Manager itself puts into a window is left alone: a saved
//     window opening, saved tabs dropped into an open window. The worker says
//     which windows those are (`held`); a tab whose event comes in up to
//     WINDOW_ARRIVAL_MS after the last such tab still counts.
//   * At browser start the worker may be woken in the middle of the restore
//     and never hear of a window being created, so for STARTUP_MS after the
//     browser session began no tab is moved.
//   * The checks run one after the other. They used to run all at once: every
//     tab of a burst saw the full window and every one of them was moved out
//     (a user with the limit at 20 found 94 tabs in 94 windows). Now only the
//     tabs over the limit go.
// The browser is passed in (the worker wires it in background/tabs.ts), so the
// rules are unit tested with a fake one (tests/tabLimit.test.ts).

export interface LimitTab {
	id? : number;
	windowId? : number;
	incognito? : boolean;
}

export interface TabLimitApi {
	now() : number;
	// the setting; 0 is off
	limit() : Promise<number>;
	// when the worker first ran in this browser session; 0 when not known
	sessionStart() : Promise<number>;
	// the tab as it is now; undefined when it is gone
	tab(tabId : number) : Promise<LimitTab | undefined>;
	// how many tabs the window holds now
	count(windowId : number) : Promise<number>;
	// the tab into a new window of its own
	moveOut(tab : LimitTab) : Promise<void>;
	// Tab Manager is putting tabs into this window right now
	held?(windowId : number) : boolean;
	// a check that threw (a move the browser refused)
	failed?(error : unknown) : void;
}

export const WINDOW_ARRIVAL_MS = 3000;
export const STARTUP_MS = 15000;

export function tabLimiter(api : TabLimitApi) {
	// window id -> until when a tab in it counts as arriving with it
	const arriving = new Map<number, number>();
	let queue : Promise<void> = Promise.resolve();
	// tabs whose check is queued or running
	let waiting = 0;

	// a tab that came in at `at` is not a new tab of this window
	function exempt(windowId : number, at : number) : boolean {
		if (api.held?.(windowId)) {
			arriving.set(windowId, at + WINDOW_ARRIVAL_MS);
			return true;
		}
		return (arriving.get(windowId) ?? 0) >= at;
	}

	async function check(tab : LimitTab, at : number) : Promise<void> {
		const limit = await api.limit();
		if (!(limit > 0)) return;
		const started = await api.sessionStart();
		if (started > 0 && at - started < STARTUP_MS) return;
		const now = await api.tab(tab.id!);
		if (!now || now.windowId === undefined) return;
		if (exempt(now.windowId, at)) return;
		// the count and the tab once more, asked for together: the count is
		// then no older than what is known of the tab
		const [tabs, still] = await Promise.all([api.count(now.windowId), api.tab(tab.id!)]);
		// a tab the user has moved to another window meanwhile stays where
		// they put it (moving tabs is never limited)
		if (!still || still.windowId !== now.windowId) return;
		// its window may have been reported, or held, only just now
		if (exempt(still.windowId, at)) return;
		if (tabs > limit) await api.moveOut(still);
	}

	return {
		// windows.onCreated
		windowCreated(windowId : number) : void {
			const at = api.now();
			// tidy up, but not while tabs wait for their turn: a tab is held
			// against what its window was reported with when the tab came in,
			// however long ago that is by the time of its check
			if (waiting === 0) for (const [id, until] of arriving) if (until < at) arriving.delete(id);
			arriving.set(windowId, at + WINDOW_ARRIVAL_MS);
		},
		// tabs.onCreated; resolves when the limit has dealt with the tab
		tabCreated(tab : LimitTab) : Promise<void> {
			if (tab.id === undefined) return Promise.resolve();
			// when the tab came in is noted here, before anything is awaited:
			// its turn may come much later
			const at = api.now();
			if (tab.windowId !== undefined && exempt(tab.windowId, at)) return Promise.resolve();
			waiting++;
			// whatever a check does, the next one gets its turn
			queue = queue.then(() => check(tab, at)).catch((e) => {
				try { api.failed?.(e); } catch (_) { /* the report of a failure failed */ }
			}).then(() => { waiting--; });
			return queue;
		}
	};
}
