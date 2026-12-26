// refresh-check: the scenarios, and what is counted for each. Shared by
// check.mjs (Chrome and other Chromium browsers) and firefox.mjs.

import {readFileSync} from 'node:fs'

export const median = (a) => { const s = a.filter((x) => typeof x === 'number' && isFinite(x)).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN }
export const f = (v) => (typeof v !== 'number' || !isFinite(v) ? '-' : Number.isInteger(v) ? String(v) : v.toFixed(v < 10 ? 2 : 1))

// ------------------------------------------------------------------ scenarios
// What happens in the browser while the popup is open. `act` makes it happen
// (c: the tabs and helpers below, given by the harness: check.mjs for Chrome,
// firefox.mjs for Firefox), `undo` puts things back afterwards (not
// measured), `expect` is the event that has to reach the popup: without it the
// scenario measured nothing. `optional`: a browser may not report it (sound
// without an audio device). All of it happens in a background window: the
// popup closes when another window takes the focus.
//   c.A, c.B   the active tab of the first window, and its second tab (awake, not active)
//   c.win, c.win2, c.own   the first and second window, the window of the page itself (--page tab)
//   c.api(fn, ...args)     runs fn in an extension page, with `chrome` as the browser's API
//   c.pageA.evaluate(fn, arg)   runs fn in tab A's page
//   c.pages.C, .D, .E      the same for the active tabs of the second, third and fourth window
//   c.url(name)            a local page titled name
//   c.background           how a window opens without taking the focus
//   c.drag(from, to, o)    a real drag in the page (Chrome only: `drag` scenarios)
// run in a tab's page: a tone far too quiet to hear, loud enough for the
// browser to call the tab audible
const startSound = () => {
	const ctx = new AudioContext(), osc = ctx.createOscillator(), gain = ctx.createGain()
	gain.gain.value = 0.002
	osc.connect(gain).connect(ctx.destination)
	osc.start()
	window.__sound = ctx
}
// run in a tab's page: a new title every second, the first after `delay` ms
const startTicking = (delay) => {
	let i = 0
	window.__ticking = setTimeout(() => {
		document.title = 'Busy 0'
		window.__ticking = setInterval(() => { document.title = 'Busy ' + (++i) }, 1000)
	}, delay)
}
const stopBusy = () => { clearTimeout(window.__ticking); clearInterval(window.__ticking); if (window.__sound) { window.__sound.close(); window.__sound = null } }

export const SCENARIOS = [
	{name: 'idle', what: 'nothing happens', act: async () => {}},
	{name: 'title', what: 'a tab changes its title', expect: /tabs\.onUpdated .*title/,
		act: (c) => c.pageA.evaluate((n) => { document.title = 'Renamed ' + n }, c.n)},
	// a page that keeps changing its title (a timer, a blinking "(1) new message"):
	// 20 changes, 100 ms apart. "first refresh" says how long the list stayed as it was
	{name: 'titleTicks', what: 'a tab changes its title 20 times in 2 seconds', expect: /tabs\.onUpdated .*title/, settle: 3500,
		act: (c) => c.pageA.evaluate((n) => { let i = 0; const t = setInterval(() => { document.title = 'Tick ' + n + '.' + (++i); if (i === 20) clearInterval(t) }, 100) }, c.n)},
	{name: 'favicon', what: 'a tab changes its icon', expect: /tabs\.onUpdated .*favIconUrl/,
		act: (c) => c.pageA.evaluate((n) => {
			let link = document.querySelector('link[rel=icon]')
			if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link) }
			link.href = '/favicon2.png?' + n
		}, c.n),
		undo: (c) => c.pageA.evaluate(() => { document.querySelector('link[rel=icon]').href = '/favicon.png' })},
	// 5 s: the playing tile's pulse and badge take a few seconds to come to rest
	{name: 'soundStart', what: 'a tab starts playing sound', expect: /tabs\.onUpdated .*audible/, optional: true, settle: 5000,
		act: (c) => c.pageA.evaluate(startSound)},
	{name: 'soundPlays', what: 'the sound keeps playing', needs: 'soundStart', act: async () => {}},
	// the browser keeps the speaker icon for a moment after the sound ends
	{name: 'soundStop', what: 'the sound ends', expect: /tabs\.onUpdated .*audible/, optional: true, settle: 4000,
		act: (c) => c.pageA.evaluate(() => window.__sound && window.__sound.close())},
	{name: 'mute', what: 'a tab is muted', expect: /tabs\.onUpdated .*mutedInfo/,
		act: (c) => c.api((id) => chrome.tabs.update(id, {muted: true}), c.A),
		undo: (c) => c.api((id) => chrome.tabs.update(id, {muted: false}), c.A)},
	{name: 'load', what: 'a tab loads another page', expect: /tabs\.onUpdated .*status/,
		act: (c) => c.api((id, url) => chrome.tabs.update(id, {url}), c.A, c.url('Loaded ' + c.n))},
	{name: 'pin', what: 'a tab is pinned', expect: /tabs\.onUpdated .*pinned/,
		act: (c) => c.api((id) => chrome.tabs.update(id, {pinned: true}), c.B),
		undo: (c) => c.api(async (id) => { await chrome.tabs.update(id, {pinned: false}); await chrome.tabs.move(id, {index: 1}) }, c.B)},
	{name: 'activate', what: 'another tab becomes the active one of its window', expect: /tabs\.onActivated/,
		act: (c) => c.api((id) => chrome.tabs.update(id, {active: true}), c.B),
		undo: (c) => c.api((id) => chrome.tabs.update(id, {active: true}), c.A)},
	{name: 'move', what: 'a tab moves to the end of its window', expect: /tabs\.onMoved/,
		act: (c) => c.api((id) => chrome.tabs.move(id, {index: -1}), c.B),
		undo: (c) => c.api((id) => chrome.tabs.move(id, {index: 1}), c.B)},
	{name: 'sleep', what: 'a tab goes to sleep (is discarded)', expect: /discarded|tabs\.onReplaced/,
		act: async (c) => { c.B = await c.api(async (id) => { const t = await chrome.tabs.discard(id); return t ? t.id : id }, c.B) },
		undo: (c) => c.api((id) => chrome.tabs.reload(id), c.B)},
	{name: 'open', what: 'a tab opens in the background', expect: /tabs\.onCreated/,
		act: async (c) => { c.made = await c.api(async (windowId, url) => (await chrome.tabs.create({windowId, url, active: false})).id, c.win, c.url('New ' + c.n)) }},
	{name: 'close', what: 'a tab closes', expect: /tabs\.onRemoved/, needs: 'open',
		act: (c) => c.api((id) => chrome.tabs.remove(id), c.made)},
	{name: 'openWindow', what: 'a window with 10 tabs opens', expect: /windows\.onCreated/,
		act: async (c) => { c.madeWin = await c.api(async (urls, how) => (await chrome.windows.create({url: urls, width: 900, height: 700, ...how})).id, Array.from({length: 10}, (_, i) => c.url('Window ' + c.n + '.' + (i + 1))), c.background) }},
	{name: 'closeWindow', what: 'a window with 10 tabs closes', expect: /windows\.onRemoved/, needs: 'openWindow',
		act: (c) => c.api((id) => chrome.windows.remove(id), c.madeWin)},
	// 20 sleeping tabs of the second window wake up and load together, as after
	// a browser start or a "reload all"; `done` waits for the last one
	{name: 'wakeMany', what: '20 sleeping tabs load at once', expect: /tabs\.onUpdated .*status/,
		act: (c) => c.api(async (windowId) => {
			const tabs = (await chrome.tabs.query({windowId})).filter((t) => t.index >= 1 && t.index <= 20)
			await Promise.all(tabs.map((t) => chrome.tabs.reload(t.id)))
		}, c.win2),
		done: (c) => c.api(async (windowId) => {
			for (let i = 0; i < 100; i++) {
				const tabs = (await chrome.tabs.query({windowId})).filter((t) => t.index >= 1 && t.index <= 20)
				if (tabs.every((t) => t.status === 'complete' && !t.discarded)) return
				await new Promise((r) => setTimeout(r, 100))
			}
		}, c.win2)},
	{name: 'sleepMany', what: '20 tabs go to sleep at once', expect: /discarded|tabs\.onReplaced/, needs: 'wakeMany',
		act: (c) => c.api(async (windowId) => {
			const tabs = (await chrome.tabs.query({windowId})).filter((t) => t.index >= 1 && t.index <= 20)
			await Promise.all(tabs.map((t) => chrome.tabs.discard(t.id).catch(() => {})))
		}, c.win2)},
	// A browser that is in use while the popup is open, for 10 seconds: two tabs
	// (the active ones of the second and third window) change their title every
	// second, half a second apart, and two (tab A and the active tab of the
	// fourth window) play sound. The numbers are those 10 seconds' totals
	{name: 'busy', what: 'for 10 seconds two tabs change their title every second and two play sound', expect: /tabs\.onUpdated .*title/, settle: 10000,
		act: async (c) => {
			await c.pages.C.evaluate(startTicking, 0)
			await c.pages.D.evaluate(startTicking, 500)
			await c.pageA.evaluate(startSound)
			await c.pages.E.evaluate(startSound)
		},
		// the browser keeps the speaker icon for a moment after the sound ends
		undo: async (c) => {
			for (const p of [c.pages.C, c.pages.D, c.pageA, c.pages.E]) await p.evaluate(stopBusy)
			await new Promise((r) => setTimeout(r, 3000))
		}},
	// a real drag (Chrome's own drag pipeline, as tools/drag-check): tab B is
	// picked up, carried over 20 rows of its window and let go where nothing
	// takes it. No browser event comes: what the popup does is its own doing
	{name: 'dragOver', what: 'a tab is dragged over 20 others and let go', drag: true,
		act: async (c) => { c.dragSteps = await c.drag('#tab-' + c.B, '#tab-' + (await c.tabAt(21)), {cancel: true}) }},
	{name: 'dragDrop', what: 'a tab is dragged 10 places down and dropped', expect: /tabs\.onMoved/, drag: true,
		act: async (c) => { c.dragSteps = await c.drag('#tab-' + c.B, '#tab-' + (await c.tabAt(11)), {}) },
		undo: (c) => c.api((id) => chrome.tabs.move(id, {index: 1}), c.B)},
	// only with --page tab: the toolbar popup closes when another window takes the focus
	{name: 'focus', what: 'another window gets the focus', expect: /windows\.onFocusChanged/, tabOnly: true,
		act: (c) => c.api((id) => chrome.windows.update(id, {focused: true}), c.win2),
		undo: (c) => c.api((id) => chrome.windows.update(id, {focused: true}), c.own)},
]

// the scenarios of a run: all, or --only (with the ones those need first)
export function pick(only, keep) {
	if (only) for (const name of only) if (!SCENARIOS.some((s) => s.name === name)) throw new Error('no scenario ' + name + ': ' + SCENARIOS.map((s) => s.name).join(', '))
	return SCENARIOS.filter(keep).filter((s) => !only || only.includes(s.name) || SCENARIOS.some((x) => only.includes(x.name) && x.needs === s.name))
}

// ------------------------------------------------------------------ one row
// the numbers of one scenario run, from the probe and the browser's counters
export function row(p, m0, m1) {
	// a browser without these counters (Firefox)
	const d = (k) => (m0 && m1 ? m1[k] - m0[k] : NaN)
	const other = Object.entries(p.renders).filter(([k]) => k.startsWith('other:'))
	const events = {}
	for (const [, name, detail] of p.events) { const k = detail ? name + ' ' + detail : name; events[k] = (events[k] || 0) + 1 }
	const tileRenders = p.renders.tile || 0
	return {
		events,
		tabEvents: p.events.filter(([, name]) => name.startsWith('tabs.') || name.startsWith('windows.')).length,
		refreshes: p.calls['windows.getAll'] || 0,
		// when the first one started, from the action on
		firstRefreshMs: p.refreshAt.length ? p.refreshAt[0] : NaN,
		commits: p.commits,
		tileRenders,
		// how many times over the open tabs' tiles were rendered: 1 = every tile once
		tilePasses: p.openTiles ? Math.ceil(100 * tileRenders / p.openTiles) / 100 : 0,
		cardRenders: p.renders.windowCard || 0,
		savedTileRenders: p.renders.savedTile || 0,
		savedCardRenders: p.renders.savedCard || 0,
		otherRenders: other.reduce((s, [, n]) => s + n, 0),
		tilesChanged: p.tilesChanged,
		domChanges: p.domChanges,
		layouts: d('LayoutCount'),
		restyles: d('RecalcStyleCount'),
		mainMs: d('TaskDuration') * 1000,
		scriptMs: d('ScriptDuration') * 1000,
		layoutMs: d('LayoutDuration') * 1000,
		restyleMs: d('RecalcStyleDuration') * 1000,
		longTasks: p.longtasks.length,
		openTiles: p.openTiles, tiles: p.tiles,
		calls: p.calls, renders: p.renders, mounts: p.mounts,
	}
}

export const COLS = [
	['tabEvents', 'events'], ['refreshes', 'refreshes'], ['firstRefreshMs', '1st at ms'], ['commits', 'commits'], ['tileRenders', 'tiles drawn'], ['tilePasses', 'passes'], ['cardRenders', 'cards'],
	['savedTileRenders', 'saved tiles'], ['otherRenders', 'other'], ['tilesChanged', 'tiles changed'], ['domChanges', 'dom changes'],
	['layouts', 'layouts'], ['restyles', 'restyles'], ['mainMs', 'main ms'], ['scriptMs', 'script ms'],
]

// ------------------------------------------------------------------ the table
// Prints the medians, the events and the verdict (against opt.budget when
// given); returns {results, failed}.
export function report(wanted, runs, notes, opt) {
	let failed = false
	const results = wanted.map((s) => {
		const good = runs[s.name].filter(Boolean)
		const seen = good.filter((r) => r.seen)
		const use = seen.length ? seen : good
		return {name: s.name, what: s.what, optional: !!s.optional, seen: seen.length, runs: runs[s.name],
			median: Object.fromEntries(COLS.map(([k]) => [k, median(use.map((r) => r[k]))])),
			events: use.length ? use[use.length - 1].events : {}, last: use[use.length - 1] || null}
	})
	const size = results.find((r) => r.last)?.last
	console.log('\nmedian of ' + opt.runs + ' runs' + (size ? '; the page shows ' + size.openTiles + ' open tabs and ' + (size.tiles - size.openTiles) + ' saved tabs' : ''))
	const w = [14, ...COLS.map(([, name]) => Math.max(name.length, 6) + 2)]
	console.log('scenario'.padEnd(w[0]) + COLS.map(([, name], i) => name.padStart(w[i + 1])).join(''))
	for (const r of results) console.log(r.name.padEnd(w[0]) + COLS.map(([k], i) => (r.last ? f(r.median[k]) : 'n/a').padStart(w[i + 1])).join(''))
	console.log('\nevents that reached the popup, last run:')
	for (const r of results) console.log('  ' + r.name.padEnd(12) + (Object.entries(r.events).map(([k, n]) => k + (n > 1 ? ' x' + n : '')).join(', ') || '(none)'))
	for (const n of notes) console.log('note: ' + n)

	const failures = []
	for (const r of results) {
		if (r.seen) continue
		if (r.optional) console.log('note: ' + r.name + ': the browser did not report it here, not checked')
		else failures.push(r.name + ': ' + (r.last ? 'the event did not reach the popup' : 'the popup closed in every run'))
	}
	if (opt.budget) {
		const budget = JSON.parse(readFileSync(opt.budget, 'utf8'))
		for (const r of results) {
			if (!r.seen) continue
			for (const [k, max] of Object.entries((budget.max || {})[r.name] || {})) {
				const v = r.median[k]
				if (!(v <= max)) failures.push(r.name + ': ' + k + ' ' + f(v) + ' > ' + max)
			}
		}
	}
	if (failures.length) {
		failed = true
		console.log('\nFAIL' + (opt.budget ? ' against ' + opt.budget : ''))
		for (const x of failures) console.log('  ' + x)
	} else if (opt.budget) console.log('\nwithin ' + opt.budget)
	return {results, failed}
}
