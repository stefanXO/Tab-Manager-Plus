// refresh-check probe: loaded as the first script of popup.html in a COPY of the
// build (check.mjs puts it there; the extension itself never ships it). It
// records what the open popup does when something happens in the browser:
//   - the tab, window and storage events that reach the page (a tab update
//     with the fields that changed)
//   - every call into the extension APIs (a list refresh is a windows.getAll)
//   - every React commit, and which components rendered in it: tab tiles,
//     window cards, saved tiles, saved cards, the rest by name
//   - what changed in the page afterwards (DOM mutations, and how many tiles
//     they touched): a render that changes nothing is wasted work
// check.mjs calls __refreshProbe.mark() before an action and take() after it.
(() => {
	"use strict";
	const now = () => performance.now();
	let since = now();
	let commits = 0;
	let renders = {};      // kind -> count ("tile", "windowCard", "savedTile", "savedCard", "other:<Name>")
	let mounts = {};       // the same, for components that rendered for the first time
	let calls = {};        // "windows.getAll" -> count
	let refreshAt = [];    // ms since mark of every windows.getAll
	let events = [];       // [ms since mark, name, detail]
	let domChanges = 0;
	let tilesChanged = new Set();
	let longtasks = [];

	// ---- which components rendered in a commit --------------------------------
	// React keeps two copies of every component's fiber and swaps them when the
	// component is worked on; a part of the tree it skips keeps the very same
	// objects. `current` holds the fibers that were on screen after the last
	// commit: a fiber found in it again was skipped, with everything under it.
	// A fiber that was worked on carries the PerformedWork flag (1) when its
	// render ran; one whose shouldComponentUpdate said no does not.
	const current = new WeakSet();
	const COMPONENT = new Set([0, 1, 11, 14, 15]); // function, class, forwardRef, memo, simple memo
	function hostOf(fiber) {
		for (let f = fiber.child; f; f = f.child) if (f.tag === 5) return f.stateNode;
		return null;
	}
	function kindOf(fiber) {
		const el = hostOf(fiber);
		const cl = el && el.classList;
		if (cl && cl.contains("tab")) return el.closest(".session") ? "savedTile" : "tile";
		if (cl && cl.contains("window")) return cl.contains("session") ? "savedCard" : "windowCard";
		const type = fiber.type;
		const name = type && (type.displayName || type.name || (type.type && type.type.name));
		return "other:" + (name || "?");
	}
	function walk(root) {
		const stack = [root];
		while (stack.length) {
			const f = stack.pop();
			if (current.has(f)) continue;
			current.add(f);
			if (f.alternate) current.delete(f.alternate);
			if ((f.flags & 1) && COMPONENT.has(f.tag)) {
				const kind = kindOf(f);
				renders[kind] = (renders[kind] || 0) + 1;
				if (!f.alternate) mounts[kind] = (mounts[kind] || 0) + 1;
			}
			for (let c = f.child; c; c = c.sibling) stack.push(c);
		}
	}

	// React DOM reports every commit to this hook when it finds one at load
	let ids = 0;
	window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
		supportsFiber: true,
		isDisabled: false,
		renderers: new Map(),
		inject(renderer) { const id = ++ids; this.renderers.set(id, renderer); return id; },
		checkDCE() {},
		onScheduleFiberRoot() {},
		onCommitFiberRoot(id, root) {
			commits++;
			try { walk(root.current); } catch (e) { console.error("refresh probe", e); }
		},
		onCommitFiberUnmount() {},
		onPostCommitFiberRoot() {},
		setStrictMode() {},
	};

	// ---- extension API calls, counted by name ---------------------------------
	// Firefox has its own `browser`; in Chrome the page reaches `chrome` through its polyfill
	const api = globalThis.browser || globalThis.chrome;
	function wrap(obj, prefix, names) {
		if (!obj) return;
		for (const name of names || Object.keys(obj)) {
			let f;
			try { f = obj[name]; } catch { continue; }
			if (typeof f !== "function" || /^[A-Z]/.test(name)) continue;
			const key = prefix + "." + name;
			try {
				obj[name] = function (...args) {
					calls[key] = (calls[key] || 0) + 1;
					if (key === "windows.getAll") refreshAt.push(Math.round(now() - since));
					return f.apply(this, args);
				};
			} catch { /* read-only: not counted */ }
		}
	}
	if (api) {
		const area = ["get", "set", "remove", "clear", "getBytesInUse", "getKeys"];
		if (api.storage) for (const a of ["local", "sync", "session"]) wrap(api.storage[a], "storage." + a, area);
		for (const ns of ["tabs", "windows", "runtime", "sessions", "action", "permissions", "tabGroups"]) wrap(api[ns], ns);
		if (api.system) wrap(api.system.display, "system.display");
	}

	// ---- the events a list refresh follows, as they reach this page -----------
	if (api) {
		const listen = (ns, names) => {
			for (const name of names) {
				try {
					api[ns][name].addListener((first, second) => {
						let detail = "";
						// a tab update says which fields changed
						if (ns === "tabs" && name === "onUpdated") detail = Object.keys(second || {}).sort().join("+");
						else if (ns === "storage") detail = Object.keys(first || {}).sort().join("+");
						events.push([Math.round(now() - since), ns + "." + name, detail]);
					});
				} catch { /* not in this browser */ }
			}
		};
		listen("tabs", ["onCreated", "onUpdated", "onMoved", "onRemoved", "onReplaced", "onDetached", "onAttached", "onActivated"]);
		listen("windows", ["onFocusChanged", "onCreated", "onRemoved"]);
		listen("storage", ["onChanged"]);
	}

	// ---- what changed in the page ----------------------------------------------
	const seen = (records) => {
		for (const r of records) {
			domChanges++;
			const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
			const tile = el && el.closest && el.closest(".tab");
			if (tile) tilesChanged.add(tile);
		}
	};
	const observer = new MutationObserver(seen);
	const observe = () => observer.observe(document.documentElement, {subtree: true, childList: true, attributes: true, characterData: true});
	observe();

	try {
		new PerformanceObserver((list) => {
			for (const e of list.getEntries()) longtasks.push([Math.round(e.startTime - since), Math.round(e.duration)]);
		}).observe({type: "longtask"});
	} catch { /* not supported */ }

	window.__refreshProbe = {
		// take() as text, for a driver that cannot carry objects out of the page (Marionette)
		takeJSON() { return JSON.stringify(this.take()); },
		// forget everything so far: an action starts here
		mark() {
			observer.takeRecords();
			since = now();
			commits = 0; renders = {}; mounts = {}; calls = {}; refreshAt = []; events = []; domChanges = 0; tilesChanged = new Set(); longtasks = [];
		},
		// what happened since mark()
		take() {
			seen(observer.takeRecords());
			return {
				ms: Math.round(now() - since),
				commits, renders, mounts, calls, refreshAt, events, domChanges,
				tilesChanged: tilesChanged.size,
				tiles: document.querySelectorAll(".tab").length,
				openTiles: document.querySelectorAll(".window:not(.session) .tab").length,
				longtasks,
			};
		},
	};
})();
