// refresh-check: what the OPEN popup does when something happens in the browser.
//
// node tools/refresh-check/check.mjs [--ext <dir>] [--windows 5] [--tabs 44]
//      [--saved 10] [--saved-tabs 20] [--layout list|blocks] [--runs 3]
//      [--only title,load] [--json <file>] [--budget <file>] [--headed]
//
// Starts its own Chrome for Testing (~/.cache/puppeteer, or CHROME_PATH) on a
// throwaway profile, installs a COPY of the build with tools/refresh-check/
// probe.js as the first script of popup.html, opens the windows and tabs, seeds
// the saved windows, opens the toolbar button's real popup and then, one after
// the other, makes the things happen that happen while a popup is open: a tab
// changes its title, starts playing sound, loads a page, is pinned, closed ...
// (SCENARIOS below). For each it records
//   from the probe: the tab and window events that reached the popup, the list
//     refreshes (windows.getAll), React commits, how many tab tiles, window
//     cards and saved tiles rendered, and how many tiles changed in the page
//   from the browser: layouts, style recalcs and main-thread time of the popup
// Every scenario runs --runs times; the table shows the median.
//
// --budget <file>: exits 1 when a count is over the budget. Counts only: the
// same build and fixture give the same numbers on a fast and a slow machine.
// See README.md.
//
// It never connects to a running Chrome.

import {createServer} from 'node:http'
import {cpSync, existsSync, readdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs'
import {tmpdir, homedir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {deflateSync, crc32} from 'node:zlib'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..', '..')
const argv = process.argv.slice(2)
const opt = {ext: join(root, 'build', 'chrome'), windows: 5, tabs: 44, saved: 10, savedTabs: 20, runs: 3, layout: 'list', json: null, budget: null, headed: false, only: null, settle: 1500, width: 800, height: 600}
const usage = () => { console.error('usage: node tools/refresh-check/check.mjs [--ext <dir>] [--windows N] [--tabs N] [--saved N] [--saved-tabs N] [--layout list|blocks] [--runs N] [--settle ms] [--only <scenario>,...] [--json <file>] [--budget <file>] [--headed]'); process.exit(2) }
for (let i = 0; i < argv.length; i++) {
	const a = argv[i], v = () => argv[++i] ?? usage()
	if (a === '--ext') opt.ext = resolve(v())
	else if (a === '--windows') opt.windows = +v()
	else if (a === '--tabs') opt.tabs = +v()
	else if (a === '--saved') opt.saved = +v()
	else if (a === '--saved-tabs') opt.savedTabs = +v()
	else if (a === '--runs') opt.runs = +v()
	else if (a === '--settle') opt.settle = +v()
	else if (a === '--layout') opt.layout = v()
	else if (a === '--only') opt.only = v().split(',')
	else if (a === '--json') opt.json = v()
	else if (a === '--budget') opt.budget = v()
	else if (a === '--headed') opt.headed = true
	else usage()
}
const LAYOUTS = {blocks: 'blocks', list: 'vertical'}
if (!LAYOUTS[opt.layout] || !(opt.runs >= 1) || !(opt.windows >= 1) || !(opt.tabs >= 3)) usage()
if (!existsSync(join(opt.ext, 'manifest.json'))) { console.error('no ' + opt.ext + ': run `node build.mjs` first'); process.exit(2) }

function chromePath() {
	const pinned = join(homedir(), '.cache', 'puppeteer', 'chrome')
	const pinnedExe = existsSync(pinned) ? readdirSync(pinned).sort().reverse().map((d) => [
		join(pinned, d, 'chrome-win64', 'chrome.exe'),
		join(pinned, d, 'chrome-linux64', 'chrome'),
		join(pinned, d, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
		join(pinned, d, 'chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
	]).flat() : []
	const found = [process.env.CHROME_PATH, ...pinnedExe].filter(Boolean).find((p) => existsSync(p))
	if (!found) throw new Error('no Chrome for Testing found: npx @puppeteer/browsers install chrome@stable (see tools/css-baseline/README.md), or set CHROME_PATH')
	return found
}

// a 16x16 PNG of one colour, as a page's favicon
function png(r, g, b) {
	const chunk = (type, data) => {
		const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
		const body = Buffer.concat([Buffer.from(type), data])
		const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0)
		return Buffer.concat([len, body, crc])
	}
	const head = Buffer.alloc(13); head.writeUInt32BE(16, 0); head.writeUInt32BE(16, 4); head[8] = 8; head[9] = 2
	const row = Buffer.from([0, ...Array.from({length: 16}, () => [r, g, b]).flat()])
	return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(16).fill(row)))), chunk('IEND', Buffer.alloc(0))])
}
const ICONS = {'/favicon.png': png(40, 120, 200), '/favicon2.png': png(200, 80, 40)}
// local pages: /p/<name> is titled <name>, with /favicon.png; nothing goes beyond 127.0.0.1
const server = createServer((req, res) => {
	const path = new URL(req.url, 'http://x').pathname
	if (ICONS[path]) { res.writeHead(200, {'content-type': 'image/png', 'cache-control': 'max-age=3600'}); res.end(ICONS[path]); return }
	if (!path.startsWith('/p/')) { res.writeHead(404); res.end(); return }
	const name = decodeURIComponent(path.slice(3)).replace(/[<&]/g, '')
	res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'})
	res.end('<!doctype html><title>' + name + '</title><link rel="icon" href="/favicon.png"><body>' + name)
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const origin = 'http://127.0.0.1:' + server.address().port
const page = (name) => origin + '/p/' + encodeURIComponent(name)

const median = (a) => { const s = a.filter((x) => typeof x === 'number' && isFinite(x)).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const f = (v) => (typeof v !== 'number' || !isFinite(v) ? '-' : Number.isInteger(v) ? String(v) : v.toFixed(v < 10 ? 2 : 1))
const puppeteer = (await import('puppeteer-core')).default

// a copy of the build with the probe as the first script of popup.html
function instrumented(dir) {
	const out = mkdtempSync(join(tmpdir(), 'tmp-refresh-check-ext-'))
	cpSync(dir, out, {recursive: true})
	cpSync(join(here, 'probe.js'), join(out, 'refresh-probe.js'))
	const html = readFileSync(join(out, 'popup.html'), 'utf8')
	if (!/<head>/i.test(html)) throw new Error(dir + '/popup.html: no <head>')
	writeFileSync(join(out, 'popup.html'), html.replace(/<head>/i, '<head><script src="refresh-probe.js"></script>'))
	return out
}

// ------------------------------------------------------------------ scenarios
// What happens in the browser while the popup is open. `act` makes it happen
// (c: the tabs and helpers below), `undo` puts things back afterwards (not
// measured), `expect` is the event that has to reach the popup: without it the
// scenario measured nothing. `optional`: a browser may not report it (sound
// without an audio device). All of it happens in a background window: the
// popup closes when another window takes the focus.
//   c.A  the active tab of the first window (awake)
//   c.B  its second tab (awake, not active)
const SCENARIOS = [
	{name: 'idle', what: 'nothing happens', act: async () => {}},
	{name: 'title', what: 'a tab changes its title', expect: /tabs\.onUpdated .*title/,
		act: (c) => c.pageA.evaluate((n) => { document.title = 'Renamed ' + n }, c.n)},
	{name: 'favicon', what: 'a tab changes its icon', expect: /tabs\.onUpdated .*favIconUrl/,
		act: (c) => c.pageA.evaluate((n) => { document.querySelector('link[rel=icon]').href = '/favicon2.png?' + n }, c.n),
		undo: (c) => c.pageA.evaluate(() => { document.querySelector('link[rel=icon]').href = '/favicon.png' })},
	{name: 'soundStart', what: 'a tab starts playing sound', expect: /tabs\.onUpdated .*audible/, optional: true,
		act: (c) => c.pageA.evaluate(() => {
			const ctx = new AudioContext(), osc = ctx.createOscillator(), gain = ctx.createGain()
			gain.gain.value = 0.05
			osc.connect(gain).connect(ctx.destination)
			osc.start()
			window.__sound = ctx
		})},
	// the browser keeps the speaker icon for a moment after the sound ends
	{name: 'soundStop', what: 'the sound ends', expect: /tabs\.onUpdated .*audible/, optional: true, settle: 4000,
		act: (c) => c.pageA.evaluate(() => window.__sound && window.__sound.close())},
	{name: 'mute', what: 'a tab is muted', expect: /tabs\.onUpdated .*mutedInfo/,
		act: (c) => c.api((id) => chrome.tabs.update(id, {muted: true}), c.A),
		undo: (c) => c.api((id) => chrome.tabs.update(id, {muted: false}), c.A)},
	{name: 'load', what: 'a tab loads another page', expect: /tabs\.onUpdated .*status/,
		act: (c) => c.api((id, url) => chrome.tabs.update(id, {url}), c.A, page('Loaded ' + c.n))},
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
		act: async (c) => { c.B = await c.api(async (id) => (await chrome.tabs.discard(id)).id, c.B) },
		undo: (c) => c.api((id) => chrome.tabs.reload(id), c.B)},
	{name: 'open', what: 'a tab opens in the background', expect: /tabs\.onCreated/,
		act: async (c) => { c.made = await c.api(async (windowId, url) => (await chrome.tabs.create({windowId, url, active: false})).id, c.win, page('New ' + c.n)) }},
	{name: 'close', what: 'a tab closes', expect: /tabs\.onRemoved/, needs: 'open',
		act: (c) => c.api((id) => chrome.tabs.remove(id), c.made)},
	{name: 'openWindow', what: 'a window with 10 tabs opens', expect: /windows\.onCreated/,
		act: async (c) => { c.madeWin = await c.api(async (urls) => (await chrome.windows.create({url: urls, focused: false, width: 900, height: 700})).id, Array.from({length: 10}, (_, i) => page('Window ' + c.n + '.' + (i + 1)))) }},
	{name: 'closeWindow', what: 'a window with 10 tabs closes', expect: /windows\.onRemoved/, needs: 'openWindow',
		act: (c) => c.api((id) => chrome.windows.remove(id), c.madeWin)},
]
const wanted = SCENARIOS.filter((s) => !opt.only || opt.only.includes(s.name) || SCENARIOS.some((x) => opt.only.includes(x.name) && x.needs === s.name))
if (opt.only) for (const name of opt.only) if (!SCENARIOS.some((s) => s.name === name)) { console.error('no scenario ' + name + ': ' + SCENARIOS.map((s) => s.name).join(', ')); process.exit(2) }

// ------------------------------------------------------------------ one row
// the numbers of one scenario run, from the probe and the browser's counters
function row(p, m0, m1) {
	const other = Object.entries(p.renders).filter(([k]) => k.startsWith('other:'))
	const events = {}
	for (const [, name, detail] of p.events) { const k = detail ? name + ' ' + detail : name; events[k] = (events[k] || 0) + 1 }
	const tileRenders = p.renders.tile || 0
	return {
		events,
		tabEvents: p.events.filter(([, name]) => name.startsWith('tabs.') || name.startsWith('windows.')).length,
		refreshes: p.calls['windows.getAll'] || 0,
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
		layouts: m1.LayoutCount - m0.LayoutCount,
		restyles: m1.RecalcStyleCount - m0.RecalcStyleCount,
		mainMs: (m1.TaskDuration - m0.TaskDuration) * 1000,
		scriptMs: (m1.ScriptDuration - m0.ScriptDuration) * 1000,
		layoutMs: (m1.LayoutDuration - m0.LayoutDuration) * 1000,
		restyleMs: (m1.RecalcStyleDuration - m0.RecalcStyleDuration) * 1000,
		longTasks: p.longtasks.length,
		openTiles: p.openTiles, tiles: p.tiles, cards: p.cards,
		calls: p.calls, renders: p.renders, mounts: p.mounts,
	}
}

// ------------------------------------------------------------------ the run
async function measure() {
	const dir = instrumented(opt.ext)
	const profile = mkdtempSync(join(tmpdir(), 'tmp-refresh-check-'))
	const browser = await puppeteer.launch({
		headless: !opt.headed,
		executablePath: chromePath(),
		userDataDir: profile,
		enableExtensions: true,
		pipe: true,
		defaultViewport: null,
		protocolTimeout: 300000,
		args: ['--window-size=1400,1000', '--force-color-profile=srgb', '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required'],
	})
	const runs = Object.fromEntries(wanted.map((s) => [s.name, []]))
	const notes = []
	try {
		const extId = await browser.installExtension(dir)
		const ctl = await browser.newPage()
		await ctl.goto('chrome-extension://' + extId + '/LICENSE.md')
		const api = (fn, ...args) => ctl.evaluate(fn, ...args)

		// the windows and tabs: all asleep but the active tab of each window, and
		// the second tab of the first one (the scenarios' tab B)
		const urls = Array.from({length: opt.windows}, (_, w) => Array.from({length: opt.tabs}, (_, i) => page('Open ' + (w + 1) + '.' + (i + 1) + ' tab number ' + (w * opt.tabs + i + 1))))
		const ids = await api(async (urls) => {
			const ids = []
			for (const url of urls) ids.push((await chrome.windows.create({url, focused: false, width: 900, height: 700})).id)
			return ids
		}, urls)
		await api(async (want) => {
			for (let i = 0; i < 1200; i++) {
				const t = await chrome.tabs.query({})
				if (t.length >= want && t.every((x) => x.status === 'complete' || x.discarded)) return
				await new Promise((r) => setTimeout(r, 100))
			}
		}, opt.windows * opt.tabs + 1)
		await api(async (ids) => {
			for (const [w, id] of ids.entries()) {
				const tabs = await chrome.tabs.query({windowId: id})
				await Promise.all(tabs.filter((t) => !t.active && !(w === 0 && t.index === 1)).map((t) => chrome.tabs.discard(t.id).catch(() => {})))
			}
		}, ids)
		const now = Date.now()
		const sessions = {}
		for (let s = 0; s < opt.saved; s++) {
			const id = 's' + s
			sessions[id] = {id, name: 'Saved ' + (s + 1), color: 'color' + (s % 15 + 1), customName: true, incognito: false, date: now - (s + 1) * 864e5,
				sessionStartTime: now - (s + 1) * 864e5, order: s,
				tabs: Array.from({length: opt.savedTabs}, (_, i) => ({id: 90000 + s * 1000 + i, index: i, windowId: 9000 + s, title: 'Saved ' + (s + 1) + '.' + (i + 1), url: page('Saved ' + (s + 1) + '.' + (i + 1)),
					active: i === 0, pinned: false, audible: false, discarded: false, highlighted: i === 0, incognito: false, status: 'complete'})),
				windowsInfo: {id: 9000 + s, focused: false, incognito: false, type: 'normal', state: 'normal', left: 0, top: 0, width: 900, height: 700}}
		}
		await api(async (values) => { await chrome.storage.local.set(values) },
			{layout: LAYOUTS[opt.layout], theme: 'dark', animations: true, windowTitles: true, tabactions: true, sessionsFeature: true, tabWidth: opt.width, tabHeight: opt.height, sessions})
		const first = await api(async (windowId) => (await chrome.tabs.query({windowId})).sort((a, b) => a.index - b.index).map((t) => ({id: t.id, url: t.url, active: t.active, discarded: t.discarded})), ids[0])
		if (!first[0].active || first[1].discarded) throw new Error('fixture: the first window\'s first tab is not its active one, or its second tab is asleep')
		const counts = await api(async () => [(await chrome.windows.getAll()).length, (await chrome.tabs.query({})).length, (await chrome.tabs.query({discarded: true})).length])
		console.log(counts[0] + ' windows (one is the control page), ' + counts[1] + ' tabs (' + counts[2] + ' asleep), ' + opt.saved + ' saved windows with ' + opt.saved * opt.savedTabs + ' saved tabs, layout ' + LAYOUTS[opt.layout] + ', popup ' + opt.width + 'x' + opt.height)
		const targetA = browser.targets().find((t) => t.type() === 'page' && t.url() === first[0].url)
		if (!targetA) throw new Error('fixture: no page for ' + first[0].url)
		const c = {api, win: ids[0], A: first[0].id, B: first[1].id, pageA: await targetA.page(), n: 0, made: null, madeWin: null}
		await sleep(2000)

		// the toolbar button's real popup; opened again should it have closed
		let popup = null, metrics = null
		const alive = () => popup && !popup.isClosed()
		async function open() {
			const opened = browser.waitForTarget((t) => t.url().includes('/popup.html?popup'), {timeout: 20000})
			await ctl.bringToFront()
			for (let i = 0; ; i++) {
				const error = await api(async () => {
					const me = await chrome.tabs.getCurrent()
					await chrome.windows.update(me.windowId, {focused: true})
					return chrome.action.openPopup().then(() => '', (e) => e.message)
				})
				if (!error) break
				if (i === 30) throw new Error(error)
				await sleep(100)
			}
			popup = await (await opened).asPage()
			// the page's own counters (a second DevTools session on the popup closes the browser)
			metrics = () => popup.metrics()
			await sleep(3000)
			if (!(await popup.evaluate(() => !!window.__refreshProbe))) throw new Error('no probe in the popup (popup.html not instrumented?)')
		}

		for (let run = 0; run < opt.runs; run++) {
			for (const s of wanted) {
				c.n++
				if (!alive()) await open()
				await popup.evaluate(() => window.__refreshProbe.mark())
				const m0 = await metrics()
				await s.act(c)
				await sleep(s.settle || opt.settle)
				if (!alive()) { notes.push(s.name + ': the popup closed (run ' + run + ')'); runs[s.name].push(null); continue }
				const m1 = await metrics()
				const r = row(await popup.evaluate(() => window.__refreshProbe.take()), m0, m1)
				r.seen = !s.expect || Object.keys(r.events).some((k) => s.expect.test(k))
				runs[s.name].push(r)
				if (s.undo) { await s.undo(c); await sleep(opt.settle) }
			}
		}
		if (alive()) await popup.evaluate(() => window.close()).catch(() => {})
	} finally {
		await browser.close().catch(() => {})
		rmSync(dir, {recursive: true, force: true})
		rmSync(profile, {recursive: true, force: true, maxRetries: 5})
	}
	return {runs, notes}
}

// ------------------------------------------------------------------ main
const COLS = [
	['tabEvents', 'events'], ['refreshes', 'refreshes'], ['commits', 'commits'], ['tileRenders', 'tiles drawn'], ['tilePasses', 'passes'], ['cardRenders', 'cards'],
	['savedTileRenders', 'saved tiles'], ['otherRenders', 'other'], ['tilesChanged', 'tiles changed'], ['domChanges', 'dom changes'],
	['layouts', 'layouts'], ['restyles', 'restyles'], ['mainMs', 'main ms'], ['scriptMs', 'script ms'],
]
const started = Date.now()
let failed = false
try {
	const {runs, notes} = await measure()
	const results = wanted.map((s) => {
		const good = runs[s.name].filter(Boolean)
		const seen = good.filter((r) => r.seen)
		const use = seen.length ? seen : good
		return {name: s.name, what: s.what, optional: !!s.optional, seen: seen.length, runs: runs[s.name],
			median: Object.fromEntries(COLS.map(([k]) => [k, median(use.map((r) => r[k]))])),
			events: use.length ? use[use.length - 1].events : {}, last: use[use.length - 1] || null}
	})
	const size = results.find((r) => r.last)?.last
	console.log('\nmedian of ' + opt.runs + ' runs' + (size ? '; the popup shows ' + size.openTiles + ' open tabs in ' + size.cards + ' windows and ' + (size.tiles - size.openTiles) + ' saved tabs' : ''))
	const w = [14, ...COLS.map(([, name]) => Math.max(name.length, 6) + 2)]
	console.log('scenario'.padEnd(w[0]) + COLS.map(([, name], i) => name.padStart(w[i + 1])).join(''))
	for (const r of results) console.log(r.name.padEnd(w[0]) + COLS.map(([k], i) => (r.last ? f(r.median[k]) : 'n/a').padStart(w[i + 1])).join(''))
	console.log('\nevents that reached the popup, last run:')
	for (const r of results) console.log('  ' + r.name.padEnd(12) + (Object.entries(r.events).map(([k, n]) => k.replace(/^tabs\.|^windows\./, (m) => m) + (n > 1 ? ' x' + n : '')).join(', ') || '(none)'))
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
	if (opt.json) writeFileSync(opt.json, JSON.stringify({opt, results}, null, 1))
	console.log((failed ? 'FAIL' : 'ok') + ' (' + Math.round((Date.now() - started) / 1000) + ' s)')
	if (failed) process.exitCode = 1
} catch (e) {
	console.error(e)
	process.exitCode = 1
} finally {
	server.close()
}
