"use strict";

// Tabs that come back asleep (#337): the Undo of a close, a saved window that
// opens, saved tabs dropped into an open window. Many tabs at once load
// nothing until they are used, but for the active and the pinned ones; a tab
// that was asleep before comes back asleep whatever their number.
//
// Firefox makes a tab asleep at once (tabs.create, `discarded`). Chrome cannot:
// the tab starts to load and is put to sleep as soon as it can be without
// losing something. Too early (no address yet) it would come back empty; before
// its title came, with its address as the title (measured in Chromium 104,
// Chrome 154 and Edge 159, 2026-12-26).
//
// No browser calls in here: the worker passes them in (background/asleep.ts),
// the tests a fake. Unit tested in tests/asleep.test.ts.

// from this many tabs on they come back asleep
export const SLEEP_FROM = 10;
// a page without a title is not waited for longer than this
export const TITLE_WAIT_MS = 5000;

// the parts of a closed or saved tab read here
export interface ComingTab {
	active? : boolean;
	pinned? : boolean;
	discarded? : boolean;
}

// For each of the tabs that come back together whether it comes asleep; `on`:
// the setting (settings.ts restoreAsleep).
export function comeAsleep(tabs : readonly ComingTab[], on : boolean) : boolean[] {
	const many = tabs.length >= SLEEP_FROM;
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

// Whether the tab has its address and its page's own title (until that comes
// the browser shows the address, without "https://"), or has loaded.
export function readyToSleep(tab : LoadingTab) : boolean {
	if (!tab.url || tab.url === "about:blank") return false;
	if (tab.status === "complete") return true;
	const plain = (s : string) => s.toLowerCase().replace(/^[a-z-]+:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");
	return !!tab.title && plain(tab.title) !== plain(tab.url);
}

export interface SleepBrowser {
	get(id : number) : Promise<LoadingTab>;
	// resolves with the tab: Edge and older Chrome give it a new id
	discard(id : number) : Promise<{ id? : number } | void>;
}

// Puts tabs to sleep, each when it is ready. One the user goes to meanwhile
// stays awake. They are watched for WATCH_MS: Chrome loads some of the tabs of
// a window it brought back itself (sessions.restore) about two seconds later,
// asleep or not (seen in 138); those are put to sleep again.
export const WATCH_MS = 10000;
const TRIES = 3;
interface Waiting {
	// TITLE_WAIT_MS, WATCH_MS are over
	late : boolean;
	over : boolean;
	// the browser is being asked just now; how often it was
	asked : boolean;
	tries : number;
	slept : boolean;
	timer? : ReturnType<typeof setTimeout>;
}
export class Sleeper {
	private readonly waiting = new Map<number, Waiting>();
	private readonly api : SleepBrowser;
	constructor(api : SleepBrowser) {
		this.api = api;
	}
	add(id : number) : Promise<void> {
		if (this.waiting.has(id)) return Promise.resolve();
		const own : Waiting = { late: false, over: false, asked: false, tries: 0, slept: false };
		// the id may change meanwhile
		const now = () => [...this.waiting].find(([, w]) => w === own)?.[0];
		own.timer = setTimeout(() => {
			own.late = true;
			own.timer = setTimeout(() => {
				own.over = true;
				// one whose server has not answered yet still sleeps when it does
				const at = now();
				if (at !== undefined && own.slept) this.drop(at);
			}, WATCH_MS - TITLE_WAIT_MS);
			const at = now();
			if (at !== undefined) void this.look(at);
		}, TITLE_WAIT_MS);
		this.waiting.set(id, own);
		return this.look(id);
	}
	// tabs.onUpdated
	async updated(id : number, tab : LoadingTab) : Promise<void> {
		const own = this.waiting.get(id);
		if (!own || own.asked) return;
		if (tab.active) return this.drop(id);
		if (tab.discarded) {
			own.slept = true;
			return;
		}
		if (!readyToSleep(tab) && !(own.late && tab.url && tab.url !== "about:blank")) return;
		own.asked = true;
		own.tries++;
		const made = await this.api.discard(id).catch(() => null);
		own.asked = false;
		// null: closed meanwhile, or refused
		if (made !== null) own.slept = true;
		if (own.over || own.tries >= TRIES) return this.drop(id);
		if (made && typeof made.id === "number" && made.id !== id && this.waiting.get(id) === own) {
			this.waiting.delete(id);
			this.waiting.set(made.id, own);
		}
	}
	// tabs.onRemoved
	drop(id : number) : void {
		const own = this.waiting.get(id);
		if (own) clearTimeout(own.timer);
		this.waiting.delete(id);
	}
	private async look(id : number) : Promise<void> {
		const tab = await this.api.get(id).catch(() => undefined);
		if (tab) await this.updated(id, tab);
		else this.drop(id);
	}
}
