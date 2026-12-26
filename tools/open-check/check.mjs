// open-check: what OPENING the real action popup costs, with many tabs.
//
// node tools/open-check/check.mjs [--ext <label>=<dir>]... [--windows 5] [--tabs 44]
//      [--saved 10] [--saved-tabs 20] [--runs 6] [--layout list|blocks]
//      [--json <file>] [--budget <file>] [--headed]
//
// For each build (default: build/chrome as "this"), starts its own Chrome for
// Testing (~/.cache/puppeteer, or CHROME_PATH) on a throwaway profile, installs
// a COPY of the build with tools/open-check/probe.js as the first script of
// popup.html, opens the windows and tabs (all but the active tab of each window
// discarded, as in a real profile with many tabs), seeds the saved windows, and
// opens the toolbar button's real popup --runs times. Per open it records
//   from a browser-wide trace: time to first contentful paint, layouts and
//     style recalcs, long tasks and main-thread busy time in the popup, busy
//     time of the extension's service worker
//   from the probe: React commits (render passes), time to the full list,
//     extension API calls (storage reads, messages, tabs/windows queries),
//     frames and resize events of the first seconds
// The first open of each build is a cold start and is reported apart; the
// table shows the median of the others.
//
// --budget <file>: exits 1 when a count of the first build is over the budget
// (the counts are deterministic: the same build and fixture give the same
// numbers on any machine, unlike times). See README.md.
//
// It never connects to a running Chrome.

import {createServer} from 'node:http'
import {cpSync, existsSync, readdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs'
import {tmpdir, homedir} from 'node:os'
import {basename, dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {deflateSync, crc32} from 'node:zlib'
import {launchBrowser} from '../chrome-launch.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..', '..')
const argv = process.argv.slice(2)
const opt = {windows: 5, tabs: 44, saved: 10, savedTabs: 20, runs: 6, layout: 'list', json: null, budget: null, headed: false, awake: false, settle: 3000, width: 800, height: 600}
const exts = []
const usage = () => { console.error('usage: node tools/open-check/check.mjs [--ext <label>=<dir>]... [--windows N] [--tabs N] [--saved N] [--saved-tabs N] [--runs N] [--layout list|blocks] [--width px] [--height px] [--awake] [--json <file>] [--budget <file>] [--headed]'); process.exit(2) }
for (let i = 0; i < argv.length; i++) {
	const a = argv[i], v = () => argv[++i] ?? usage()
	if (a === '--ext') { const s = v(), at = s.indexOf('='); exts.push(at > 0 ? {label: s.slice(0, at), dir: resolve(s.slice(at + 1))} : {label: s, dir: resolve(s)}) }
	else if (a === '--windows') opt.windows = +v()
	else if (a === '--tabs') opt.tabs = +v()
	else if (a === '--saved') opt.saved = +v()
	else if (a === '--saved-tabs') opt.savedTabs = +v()
	else if (a === '--runs') opt.runs = +v()
	else if (a === '--settle') opt.settle = +v()
	else if (a === '--layout') { opt.layout = v(); opt.layoutSet = true }
	else if (a === '--json') opt.json = v()
	else if (a === '--budget') opt.budget = v()
	else if (a === '--headed') opt.headed = true
	else if (a === '--awake') opt.awake = true
	else if (a === '--dump') opt.dump = v()
	else if (a === '--width') { opt.widths = v().split(',').map(Number); opt.width = opt.widths[0]; opt.widthSet = true }
	else if (a === '--height') { opt.height = +v(); opt.heightSet = true }
	else if (a === '--profile') opt.profile = resolve(v())
	else usage()
}
const LAYOUTS = {blocks: 'blocks', list: 'vertical'}
if (!LAYOUTS[opt.layout] || !(opt.runs >= 2)) usage()
if (!exts.length) exts.push({label: 'this', dir: join(root, 'build', 'chrome')})
for (const e of exts) if (!existsSync(join(e.dir, 'manifest.json'))) { console.error('no ' + e.dir + ': run `node build.mjs` first'); process.exit(2) }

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

// a 16x16 PNG of one colour, as every page's favicon (a real profile's tabs have one)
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
const FAVICON = png(40, 120, 200)
// local pages: /p/<name> is titled <name>, with /favicon.png; nothing goes beyond 127.0.0.1
const server = createServer((req, res) => {
	const name = decodeURIComponent(new URL(req.url, 'http://x').pathname.replace(/^\/p\//, ''))
	if (name === '/favicon.png') { res.writeHead(200, {'content-type': 'image/png', 'cache-control': 'max-age=3600'}); res.end(FAVICON); return }
	if (name === '/favicon.ico' || name === 'favicon.ico') { res.writeHead(404); res.end(); return }
	res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'})
	res.end('<!doctype html><title>' + name.replace(/[<&]/g, '') + '</title><link rel="icon" href="/favicon.png"><body>' + name.replace(/[<&]/g, ''))
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const origin = 'http://127.0.0.1:' + server.address().port
const page = (name) => origin + '/p/' + encodeURIComponent(name)

const median = (a) => { const s = a.filter((x) => typeof x === 'number' && isFinite(x)).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const puppeteer = (await import('puppeteer-core')).default

// a copy of the build with the probe as the first script of popup.html
function instrumented(dir) {
	const out = mkdtempSync(join(tmpdir(), 'tmp-open-check-ext-'))
	cpSync(dir, out, {recursive: true})
	cpSync(join(here, 'probe.js'), join(out, 'open-probe.js'))
	const html = readFileSync(join(out, 'popup.html'), 'utf8')
	if (!/<head>/i.test(html)) throw new Error(dir + '/popup.html: no <head>')
	writeFileSync(join(out, 'popup.html'), html.replace(/<head>/i, '<head><script src="open-probe.js"></script>'))
	return out
}

// ------------------------------------------------------------------ trace
async function readTrace(session) {
	const done = new Promise((ok) => session.once('Tracing.tracingComplete', ok))
	await session.send('Tracing.end')
	const {stream} = await done
	// The trace of a browser with many tabs runs past the longest string V8
	// allows: it is split into its events as it streams in, and only the
	// events analyzeTrace reads are parsed and kept.
	const wanted = /"name":"(navigationStart|firstContentfulPaint|Layout|UpdateLayoutTree|Paint|RunTask|ThreadControllerImpl::RunTask|thread_name)"/
	const events = []
	let depth = 0, eventDepth = 0, inString = false, escaped = false, part = '', start = -1
	for (;;) {
		const r = await session.send('IO.read', {handle: stream, size: 1 << 20})
		const text = r.base64Encoded ? Buffer.from(r.data, 'base64').toString() : r.data
		start = depth >= eventDepth && eventDepth ? 0 : -1
		for (let i = 0; i < text.length; i++) {
			const c = text[i]
			if (inString) {
				if (escaped) escaped = false
				else if (c === '\\') escaped = true
				else if (c === '"') inString = false
				continue
			}
			if (c === '"') inString = true
			else if (c === '[' && !eventDepth) eventDepth = depth + 1 // a bare array of events, or {"traceEvents":[
			else if (c === '{') {
				depth++
				if (depth === eventDepth) { start = i; part = '' }
			} else if (c === '}') {
				if (depth === eventDepth) {
					const one = part + text.slice(start, i + 1)
					part = ''
					start = -1
					if (wanted.test(one)) events.push(JSON.parse(one))
				}
				depth--
			}
		}
		if (start >= 0) part += text.slice(start)
		if (r.eof) break
	}
	await session.send('IO.close', {handle: stream})
	return events
}

function analyzeTrace(events, settleMs) {
	const nav = events.filter((e) => e.name === 'navigationStart' && /\/popup\.html\?popup/.test(e.args?.data?.documentLoaderURL || '') && e.args.data.isLoadingMainFrame)
		.sort((a, b) => a.ts - b.ts)[0]
	if (!nav) return null
	const {pid, tid, ts: t0} = nav
	const t1 = t0 + settleMs * 1000
	const inWin = (e) => e.ts >= t0 && e.ts <= t1
	const main = events.filter((e) => e.pid === pid && e.tid === tid && inWin(e) && e.ph === 'X')
	const count = (name) => main.filter((e) => e.name === name).length
	const dur = (name) => main.filter((e) => e.name === name).reduce((s, e) => s + (e.dur || 0), 0) / 1000
	const tasks = main.filter((e) => e.name === 'RunTask' || e.name === 'ThreadControllerImpl::RunTask')
	const long = tasks.filter((e) => (e.dur || 0) > 50e3)
	const fcp = events.filter((e) => e.pid === pid && e.name === 'firstContentfulPaint' && e.ts >= t0).sort((a, b) => a.ts - b.ts)[0]
	// the service workers' threads (only this extension has one)
	const swThreads = new Set(events.filter((e) => e.ph === 'M' && e.name === 'thread_name' && /ServiceWorker/i.test(e.args?.name || '')).map((e) => e.pid + ':' + e.tid))
	const sw = events.filter((e) => swThreads.has(e.pid + ':' + e.tid) && e.ph === 'X' && inWin(e) && (e.name === 'RunTask' || e.name === 'ThreadControllerImpl::RunTask'))
	if (opt.dump) dumped.push(main.filter((e) => /^(Layout|UpdateLayoutTree|RunTask|ThreadControllerImpl::RunTask)$/.test(e.name)).map((e) => ({name: e.name, at: (e.ts - t0) / 1000, ms: (e.dur || 0) / 1000, args: e.args})))
	return {
		fcpMs: fcp ? (fcp.ts - t0) / 1000 : NaN,
		layouts: count('Layout'), layoutMs: dur('Layout'),
		// layouts that redo (nearly) the whole page: one at the first frame; one per
		// frame means something switches the whole page back and forth (a width
		// media query at Chrome's 25px sizing pass of the popup). Counted, not
		// timed: the same on a fast and a slow machine, give or take a frame
		fullLayouts: main.filter((e) => e.name === 'Layout' && e.args?.beginData && e.args.beginData.totalObjects > 500 && e.args.beginData.dirtyObjects >= 0.9 * e.args.beginData.totalObjects).length,
		restyles: count('UpdateLayoutTree'), restyleMs: dur('UpdateLayoutTree'),
		paints: count('Paint'),
		longTasks: long.length, longestTaskMs: Math.max(0, ...long.map((e) => e.dur / 1000)),
		mainBusyMs: tasks.reduce((s, e) => s + (e.dur || 0), 0) / 1000,
		swBusyMs: sw.reduce((s, e) => s + (e.dur || 0), 0) / 1000,
	}
}

function analyzeProbe(p, settleMs) {
	const commits = p.commits.filter(([t]) => t <= settleMs)
	const finalTiles = commits.length ? commits[commits.length - 1][1] : 0
	const full = commits.find(([, n]) => n >= finalTiles && n > 0)
	const calls = p.callLog.filter(([t]) => t <= settleMs).map(([, k]) => k)
	const n = (re) => calls.filter((k) => re.test(k)).length
	const frames = p.frames
	const gaps = frames.slice(1).map((t, i) => [frames[i], t - frames[i]])
	// the first second after the first commit: what the user watches
	const from = commits.length ? commits[0][0] : 0
	const firstSec = gaps.filter(([t]) => t >= from && t < from + 1000).map(([, g]) => g)
	const byName = {}
	for (const k of calls) byName[k] = (byName[k] || 0) + 1
	// storage reads by the keys they asked for, and every call with its time
	const readsByKey = {}
	const log = p.callLog.filter(([t]) => t <= settleMs)
	for (const [, k, asked] of log) if (asked !== undefined) readsByKey[k.split('.')[1] + ': ' + asked] = (readsByKey[k.split('.')[1] + ': ' + asked] || 0) + 1
	return {
		commits: commits.length,
		firstCommitMs: commits.length ? commits[0][0] : NaN,
		listMs: full ? full[0] : NaN,
		lastCommitMs: commits.length ? commits[commits.length - 1][0] : NaN,
		tiles: finalTiles,
		storageReads: n(/^storage\.\w+\.(get|getKeys|getBytesInUse)$/),
		storageWrites: n(/^storage\.\w+\.(set|remove|clear)$/),
		messages: n(/^runtime\.(sendMessage|connect)$/),
		tabsWindowsCalls: n(/^(tabs|windows|tabGroups|sessions)\./),
		apiCalls: calls.length,
		resizes: p.resizes.filter(([t]) => t <= settleMs).length,
		framesFirstSec: firstSec.length,
		slowFramesFirstSec: firstSec.filter((g) => g > 50).length,
		worstFrameMs: firstSec.length ? Math.max(...firstSec) : NaN,
		fpMs: p.paints['first-paint'] ?? NaN,
		byName, readsByKey,
		callLog: log.map(([t, k, asked]) => [Math.round(t), asked === undefined ? k : k + ' ' + asked]),
		events: (p.events || []).filter(([t]) => t <= settleMs).map(([t, k, what]) => [Math.round(t), what ? k + ' ' + what : k]),
	}
}

// ------------------------------------------------------------------ fixtures
// --windows x --tabs open tabs on local pages (all but the active tab of each
// window asleep unless --awake), --saved x --saved-tabs saved windows
function syntheticFixture() {
	const windows = Array.from({length: opt.windows}, (_, w) => ({
		urls: Array.from({length: opt.tabs}, (_, i) => page('Open ' + (w + 1) + '.' + (i + 1) + ' tab number ' + (w * opt.tabs + i + 1))),
		asleep: opt.awake ? [] : Array.from({length: opt.tabs}, (_, i) => i),
		state: 'normal',
	}))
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
	return {windows, sessions, settings: {layout: LAYOUTS[opt.layout], theme: 'dark', animations: true, windowTitles: true, tabactions: true, sessionsFeature: true, tabWidth: opt.width, tabHeight: opt.height}}
}

// --profile <file>: an "everything" export of Tab Manager Plus (Options >
// Export). Same windows (minimized where they were), same number of tabs per
// window, the same tabs asleep, its saved windows and settings. Every tab
// opens http://<its host>/p/<n>: the host is kept (window names come from
// it), the path and query are not, and --host-resolver-rules sends every
// host to the local page server, so nothing goes out to the network.
// --width / --height / --layout given on the command line win over the file.
function profileFixture(file) {
	const data = JSON.parse(readFileSync(file, 'utf8'))
	if (!Array.isArray(data.windows)) throw new Error(file + ': no open windows in it (export "everything")')
	let n = 0
	const local = (url) => {
		let host = ''
		try { const u = new URL(url); if (/^https?:$/.test(u.protocol)) host = u.hostname } catch {}
		n++
		return host ? 'http://' + host + '/p/' + encodeURIComponent('Tab ' + n) : page('Tab ' + n)
	}
	const windows = data.windows.filter((w) => !w.incognito && (w.tabs || []).length).map((w) => ({
		urls: w.tabs.map((t) => local(t.url || t.pendingUrl)),
		asleep: w.tabs.filter((t) => t.discarded).map((t) => t.index),
		state: w.state,
	}))
	const sessions = {}
	for (const s of data.sessions || []) sessions[s.id] = s
	const settings = {...(data.settings || {})}
	if (opt.widthSet) settings.tabWidth = opt.width
	if (opt.heightSet) settings.tabHeight = opt.height
	if (opt.layoutSet) settings.layout = LAYOUTS[opt.layout]
	return {windows, sessions, settings}
}

// ------------------------------------------------------------------ one build
async function measureBuild(ext) {
	const dir = instrumented(ext.dir)
	const profile = mkdtempSync(join(tmpdir(), 'tmp-open-check-'))
	const browser = await launchBrowser(puppeteer, {
		headless: !opt.headed,
		executablePath: chromePath(),
		userDataDir: profile,
		enableExtensions: true,
		pipe: true,
		defaultViewport: null,
		protocolTimeout: 300000,
		args: ['--window-size=1400,1000', '--force-color-profile=srgb', '--no-first-run', '--no-default-browser-check',
			...(opt.profile ? ['--host-resolver-rules=MAP * 127.0.0.1:' + server.address().port + ', EXCLUDE localhost'] : [])],
	})
	const byWidth = []
	try {
		const extId = await browser.installExtension(dir)
		const ctl = await browser.newPage()
		await ctl.goto('chrome-extension://' + extId + '/LICENSE.md')
		const api = (fn, ...args) => ctl.evaluate(fn, ...args)

		// the windows, tabs, saved windows and settings to open the popup on
		const fx = opt.profile ? profileFixture(opt.profile) : syntheticFixture()
		await api(async (wins) => {
			for (const w of wins) {
				const made = await chrome.windows.create({url: w.urls, focused: false, width: 900, height: 700})
				w.id = made.id
			}
			return wins
		}, fx.windows).then((made) => made.forEach((w, i) => { fx.windows[i].id = w.id }))
		const want = fx.windows.reduce((n, w) => n + w.urls.length, 1)
		await api(async (want) => {
			for (let i = 0; i < 1200; i++) {
				const t = await chrome.tabs.query({})
				if (t.length >= want && t.every((x) => x.status === 'complete' || x.discarded)) return
				await new Promise((r) => setTimeout(r, 100))
			}
		}, want)
		// tabs asleep and windows minimized as the fixture says
		await api(async (wins) => {
			for (const w of wins) {
				const tabs = await chrome.tabs.query({windowId: w.id})
				await Promise.all(tabs.filter((t) => w.asleep.includes(t.index) && !t.active).map((t) => chrome.tabs.discard(t.id).catch(() => {})))
				if (w.state === 'minimized') await chrome.windows.update(w.id, {state: 'minimized'}).catch(() => {})
			}
		}, fx.windows)
		await api(async (values) => { await chrome.storage.local.set(values) }, {...fx.settings, sessions: fx.sessions})
		const counts = await api(async () => [(await chrome.windows.getAll()).length, (await chrome.tabs.query({})).length, (await chrome.tabs.query({discarded: true})).length])
		const saved = Object.values(fx.sessions)
		console.log(ext.label + ': ' + counts[0] + ' windows (one is the control page), ' + counts[1] + ' tabs (' + counts[2] + ' asleep), ' + saved.length + ' saved windows with ' + saved.reduce((n, x) => n + x.tabs.length, 0) + ' saved tabs, layout ' + fx.settings.layout + ', popup ' + fx.settings.tabWidth + 'x' + fx.settings.tabHeight)
		await sleep(2000)

		const bs = await browser.target().createCDPSession()
		// each --width in turn on the same browser and fixture
		for (const width of opt.widthSet ? opt.widths : [fx.settings.tabWidth]) {
			if (opt.widthSet) await api(async (tabWidth) => { await chrome.storage.local.set({tabWidth}) }, width)
			const runs = []
			byWidth.push({width, runs})
			if (opt.widthSet && opt.widths.length > 1) console.log(' popup width ' + width)
			for (let run = 0; run < opt.runs; run++) {
				await bs.send('Tracing.start', {transferMode: 'ReturnAsStream', traceConfig: {recordMode: 'recordAsMuchAsPossible',
					includedCategories: ['devtools.timeline', 'toplevel', 'blink.user_timing', 'loading', '__metadata']}})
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
				const p = await (await opened).asPage()
				await sleep(opt.settle + 500)
				const probe = await p.evaluate(() => window.__openProbe)
				const trace = analyzeTrace(await readTrace(bs), opt.settle)
				await p.evaluate(() => window.close()).catch(() => {})
				for (let i = 0; i < 40 && browser.targets().some((t) => t.url().includes('/popup.html')); i++) await sleep(50)
				if (!probe) throw new Error(ext.label + ': no probe data (popup.html not instrumented?)')
				const r = {run, ...analyzeProbe(probe, opt.settle), ...(trace || {})}
				runs.push(r)
				console.log('  run ' + run + (run === 0 ? ' (cold)' : '') + ': list ' + f(r.listMs) + ' ms, ' + r.commits + ' commits, ' + r.layouts + ' layouts, ' + r.longTasks + ' long tasks, main ' + f(r.mainBusyMs) + ' ms, worker ' + f(r.swBusyMs) + ' ms, ' + r.storageReads + ' storage reads, ' + r.messages + ' messages')
				await sleep(1500)
			}
		}
		await bs.detach().catch(() => {})
	} finally {
		await browser.close().catch(() => {})
		rmSync(dir, {recursive: true, force: true})
		rmSync(profile, {recursive: true, force: true, maxRetries: 5})
	}
	return byWidth
}

const f = (v) => (typeof v !== 'number' || !isFinite(v) ? '-' : Number.isInteger(v) ? String(v) : v.toFixed(1))

// ------------------------------------------------------------------ main
const COLS = [
	['listMs', 'list ms'], ['fcpMs', 'FCP ms'], ['firstCommitMs', '1st commit'], ['lastCommitMs', 'last commit'],
	['commits', 'commits'], ['layouts', 'layouts'], ['fullLayouts', 'full layouts'], ['layoutMs', 'layout ms'], ['restyles', 'restyles'], ['restyleMs', 'restyle ms'],
	['longTasks', 'long tasks'], ['longestTaskMs', 'longest ms'], ['mainBusyMs', 'main ms'], ['swBusyMs', 'worker ms'],
	['storageReads', 'st.reads'], ['storageWrites', 'st.writes'], ['messages', 'messages'], ['tabsWindowsCalls', 'tabs/win'], ['apiCalls', 'api'],
	['resizes', 'resizes'], ['framesFirstSec', 'frames 1s'], ['slowFramesFirstSec', 'slow fr'], ['worstFrameMs', 'worst fr'], ['tiles', 'tiles'],
]
const dumped = []
const started = Date.now()
const results = []
let failed = false
try {
	for (const ext of exts) {
		for (const {width, runs} of await measureBuild(ext)) {
			const warm = runs.slice(1)
			const med = Object.fromEntries(COLS.map(([k]) => [k, median(warm.map((r) => r[k]))]))
			const label = opt.widthSet && opt.widths.length > 1 ? ext.label + '@' + width : ext.label
			results.push({label, width, dir: ext.dir, cold: runs[0], median: med, runs})
		}
	}
	console.log('\nmedian of ' + (opt.runs - 1) + ' warm opens (cold open in brackets where it differs); ' + (opt.profile ? 'profile ' + basename(opt.profile) : opt.windows + 'x' + opt.tabs + ' tabs, ' + opt.saved + ' saved, layout ' + opt.layout))
	const w = Math.max(12, ...results.map((r) => r.label.length + 2))
	console.log('metric'.padEnd(13) + results.map((r) => r.label.padEnd(w)).join(''))
	for (const [k, name] of COLS) {
		console.log(name.padEnd(13) + results.map((r) => {
			const m = f(r.median[k]), c = f(r.cold[k])
			return (m + (c !== m ? ' (' + c + ')' : '')).padEnd(w)
		}).join(''))
	}
	const calls = [...new Set(results.flatMap((r) => Object.keys(r.runs[r.runs.length - 1].byName)))].sort()
	console.log('\nAPI calls, last open:')
	for (const k of calls) console.log('  ' + k.padEnd(28) + results.map((r) => String(r.runs[r.runs.length - 1].byName[k] || 0).padEnd(w)).join(''))
	const asked = [...new Set(results.flatMap((r) => Object.keys(r.runs[r.runs.length - 1].readsByKey)))].sort()
	console.log('\nstorage reads by the keys asked for, last open:')
	for (const k of asked) console.log('  ' + k.padEnd(28) + results.map((r) => String(r.runs[r.runs.length - 1].readsByKey[k] || 0).padEnd(w)).join(''))

	if (opt.budget) {
		const budget = JSON.parse(readFileSync(opt.budget, 'utf8'))
		const failures = []
		// the first build, at every width: the median of the warm opens must
		// stay within budget.max, the cold open within budget.coldMax
		for (const r of results.filter((x) => x.dir === exts[0].dir)) {
			for (const [k, max] of Object.entries(budget.max || {})) {
				const v = r.median[k]
				if (!(v <= max)) failures.push(r.label + ': ' + k + ' ' + f(v) + ' > ' + max)
			}
			for (const [k, max] of Object.entries(budget.coldMax || {})) {
				const v = r.cold[k]
				if (!(v <= max)) failures.push(r.label + ': cold ' + k + ' ' + f(v) + ' > ' + max)
			}
		}
		if (failures.length) {
			failed = true
			console.log('\nFAIL against ' + opt.budget)
			for (const x of failures) console.log('  ' + x)
		} else console.log('\nwithin ' + opt.budget)
	}
	if (opt.dump) writeFileSync(opt.dump, JSON.stringify(dumped))
	if (opt.json) writeFileSync(opt.json, JSON.stringify({opt, results}, null, 1))
	console.log((failed ? 'FAIL' : 'ok') + ' (' + Math.round((Date.now() - started) / 1000) + ' s)')
	if (failed) process.exitCode = 1
} catch (e) {
	console.error(e)
	process.exitCode = 1
} finally {
	server.close()
}
