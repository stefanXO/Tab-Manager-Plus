"use strict";

// Tabs that come back asleep (#337): the Undo of a close, a saved window that
// opens, saved tabs dropped into an open window. With many tabs open they load
// nothing until they are used, but for the active and the pinned ones; a tab
// that was asleep before comes back asleep whatever the number.
//
// Firefox makes a tab asleep at once (tabs.create, `discarded`). Chrome cannot:
// the tab starts to load and is put to sleep as soon as it can be without
// losing something. Too early (no address yet) it would come back empty; before
// its title came, with its address as the title (measured in Chromium 104,
// Chrome 154 and Edge 159, 2026-12-26).
//
// No browser calls in here: the worker passes them in (background/asleep.ts),
// the tests a fake. Unit tested in tests/asleep.test.ts.

// from this many tabs on, open and coming back together, they come back asleep
export const SLEEP_FROM = 5;
// a page's title is waited for this long, from when its server answered
export const TITLE_WAIT_MS = 5000;

// the parts of a closed or saved tab read here
export interface ComingTab {
	active? : boolean;
	pinned? : boolean;
	discarded? : boolean;
}

// For each of the tabs that come back together whether it comes asleep; `on`:
// the setting (settings.ts restoreAsleep); `open`: how many tabs are open in
// all windows before.
export function comeAsleep(tabs : readonly ComingTab[], on : boolean, open : number) : boolean[] {
	const many = open + tabs.length >= SLEEP_FROM;
	return tabs.map((t) => on && !t.active && (!!t.discarded || (many && !t.pinned)));
}

// Whether Firefox can make a tab with this address asleep: a web page. (An
// about: page it refuses anyway, a new tab has nothing to load.)
export function canStartAsleep(url : string | undefined) : boolean {
	return /^https?:\/\//i.test(url || "");
}

// the parts of an open tab read here
export interface LoadingTab {
	url? : string;
	title? : string;
	status? : string;
	active? : boolean;
	discarded? : boolean;
}

// Whether the tab has its address and shows its title. `title`: the one it had
// before; a page may show another first ("Loading", a check of the browser), which
// a tab asleep would keep. Without it: any title of its own (until that comes
// the browser shows the address, without "https://"), or loaded.
export function readyToSleep(tab : LoadingTab, title? : string) : boolean {
	if (!hasAddress(tab)) return false;
	const plain = (s : string) => s.toLowerCase().replace(/^[a-z-]+:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");
	if (title && plain(title) !== plain(tab.url!)) return tab.title === title;
	return tab.status === "complete" || (!!tab.title && plain(tab.title) !== plain(tab.url!));
}
function hasAddress(tab : LoadingTab) : boolean {
	return !!tab.url && tab.url !== "about:blank";
}

export interface SleepBrowser {
	get(id : number) : Promise<LoadingTab>;
	// resolves with the tab: Edge and some versions of Chrome give it a new id
	discard(id : number) : Promise<{ id? : number } | void>;
}

// Puts tabs to sleep, each when it is ready. One the user goes to meanwhile
// stays awake. Chrome loads some of the tabs of a window it brought back itself
// (sessions.restore) about two seconds later, asleep or not (seen in 138): with
// `again` a tab that wakes within WATCH_MS is put to sleep once more. Only once:
// a second time it is the user (Reload in the tab's menu).
export const WATCH_MS = 10000;
const TRIES = 2;
interface Waiting {
	title? : string;
	// TITLE_WAIT_MS, WATCH_MS are over, from when its server answered
	late : boolean;
	over : boolean;
	// the browser is being asked just now; how often the tab went to sleep
	asked : boolean;
	slept : number;
	timer? : ReturnType<typeof setTimeout>;
}
export class Sleeper {
	private readonly waiting = new Map<number, Waiting>();
	private readonly api : SleepBrowser;
	private readonly times : number;
	constructor(api : SleepBrowser, again : boolean) {
		this.api = api;
		this.times = again ? TRIES : 1;
	}
	// `title`: the one it had before, if known
	add(id : number, title? : string) : Promise<void> {
		if (this.waiting.has(id)) return Promise.resolve();
		this.waiting.set(id, { title, late: false, over: false, asked: false, slept: 0 });
		return this.look(id);
	}
	// tabs.onUpdated
	async updated(id : number, tab : LoadingTab) : Promise<void> {
		const own = this.waiting.get(id);
		if (!own || own.asked) return;
		if (tab.active) return this.drop(id);
		if (hasAddress(tab) && !own.timer) this.startClock(own);
		if (tab.discarded) {
			// Firefox made it so, or this is the news of the sleep below
			own.slept = Math.max(own.slept, 1);
			if (own.slept >= this.times) this.drop(id);
			return;
		}
		if (!readyToSleep(tab, own.title) && !(own.late && hasAddress(tab))) return;
		own.asked = true;
		const made = await this.api.discard(id).catch(() => null);
		own.asked = false;
		// null: refused (asked again when the tab changes), or closed
		if (made !== null) own.slept++;
		if (own.over || own.slept >= this.times) return this.drop(id);
		if (made && typeof made.id === "number" && made.id !== id && this.waiting.get(id) === own) {
			this.waiting.delete(id);
			this.waiting.set(made.id, own);
		}
	}
	// tabs.onActivated: the user went to it, or the browser made it active and
	// another one since (a window coming back): only the first counts
	async visited(id : number) : Promise<void> {
		if (this.waiting.has(id)) await this.look(id);
	}
	// tabs.onRemoved, or it is about to be closed
	drop(id : number) : void {
		const own = this.waiting.get(id);
		if (own) clearTimeout(own.timer);
		this.waiting.delete(id);
	}
	private startClock(own : Waiting) : void {
		// the id may change meanwhile
		const now = () => [...this.waiting].find(([, w]) => w === own)?.[0];
		own.timer = setTimeout(() => {
			own.late = true;
			own.timer = setTimeout(() => {
				own.over = true;
				const at = now();
				if (at !== undefined) this.drop(at);
			}, WATCH_MS - TITLE_WAIT_MS);
			const at = now();
			if (at !== undefined) void this.look(at);
		}, TITLE_WAIT_MS);
	}
	private async look(id : number) : Promise<void> {
		const tab = await this.api.get(id).catch(() => undefined);
		if (tab) await this.updated(id, tab);
		else this.drop(id);
	}
}
