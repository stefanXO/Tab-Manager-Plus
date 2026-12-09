// open-check probe: loaded as the first script of popup.html in a COPY of the
// build (check.mjs puts it there; the extension itself never ships it). It
// records what opening the popup costs, from the page's own point of view:
//   - every React commit (through the hook React DevTools would use), with the
//     number of tiles in the page at that moment
//   - every call into the extension APIs (storage, tabs, windows, runtime ...)
//   - the frames of the first seconds (requestAnimationFrame gaps)
//   - resize events, long tasks, first paint
// check.mjs reads window.__openProbe once the popup has settled.
(() => {
	"use strict";
	const now = () => performance.now();
	const P = window.__openProbe = {
		commits: [],      // [ms, tiles in the page]
		calls: {},        // "tabs.query" -> count
		callLog: [],      // [ms, name] in order
		frames: [],       // rAF timestamps
		resizes: [],      // [ms, innerWidth, innerHeight]
		longtasks: [],    // [start ms, duration ms]
		paints: {},       // first-paint, first-contentful-paint
	};

	// React DOM reports every commit to this hook when it finds one at load
	let ids = 0;
	const tiles = document.getElementsByClassName("tab");
	window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
		supportsFiber: true,
		isDisabled: false,
		renderers: new Map(),
		inject(renderer) { const id = ++ids; this.renderers.set(id, renderer); return id; },
		checkDCE() {},
		onScheduleFiberRoot() {},
		onCommitFiberRoot() { P.commits.push([now(), tiles.length]); },
		onCommitFiberUnmount() {},
		onPostCommitFiberRoot() {},
		setStrictMode() {},
	};

	// extension API calls, counted by name
	const api = globalThis.chrome;
	function wrap(obj, prefix, names) {
		if (!obj) return;
		for (const name of names || Object.keys(obj)) {
			let f;
			try { f = obj[name]; } catch { continue; }
			if (typeof f !== "function" || /^[A-Z]/.test(name)) continue;
			const key = prefix + "." + name;
			try {
				obj[name] = function (...args) {
					P.calls[key] = (P.calls[key] || 0) + 1;
					P.callLog.push([now(), key]);
					return f.apply(this, args);
				};
			} catch { /* read-only: not counted */ }
		}
	}
	if (api) {
		const area = ["get", "set", "remove", "clear", "getBytesInUse", "getKeys"];
		if (api.storage) for (const a of ["local", "sync", "session"]) wrap(api.storage[a], "storage." + a, area);
		for (const ns of ["tabs", "windows", "runtime", "sessions", "action", "browserAction", "permissions", "contextMenus", "bookmarks", "tabGroups"]) wrap(api[ns], ns);
		if (api.system) wrap(api.system.display, "system.display");
	}

	// frames: every rAF for the first 4 seconds
	const until = 4000;
	const frame = (t) => { P.frames.push(t); if (t < until) requestAnimationFrame(frame); };
	requestAnimationFrame(frame);

	addEventListener("resize", () => P.resizes.push([now(), innerWidth, innerHeight]));

	try {
		new PerformanceObserver((list) => {
			for (const e of list.getEntries()) P.longtasks.push([e.startTime, e.duration]);
		}).observe({type: "longtask", buffered: true});
	} catch { /* not supported */ }
	try {
		new PerformanceObserver((list) => {
			for (const e of list.getEntries()) P.paints[e.name] = e.startTime;
		}).observe({type: "paint", buffered: true});
	} catch { /* not supported */ }
})();
