// refresh-check: what the OPEN popup does when something happens in the browser.
//
// node tools/refresh-check/check.mjs [--ext <dir>] [--windows 5] [--tabs 44]
//      [--saved 10] [--saved-tabs 20] [--layout list|blocks] [--runs 3]
//      [--only title,load] [--page popup|tab] [--json <file>] [--budget <file>] [--headed]
//
// Starts its own Chrome for Testing (~/.cache/puppeteer, or CHROME_PATH) on a
// throwaway profile, installs a COPY of the build with tools/refresh-check/
// probe.js as the first script of popup.html, opens the windows and tabs, seeds
// the saved windows, opens the toolbar button's real popup (--page tab: the
// same page in a tab of its own, as "Open in own tab" does) and then, one after
// the other, makes the things happen that happen while it is open: a tab
// changes its title, starts playing sound, loads a page, is pinned, closed, 20
// tabs load at once, a tab is dragged over the list ... (scenarios.mjs). For
// each it records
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
import {pick, row, report} from './scenarios.mjs'
import {launchBrowser} from '../chrome-launch.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..', '..')
const argv = process.argv.slice(2)
const opt = {ext: join(root, 'build', 'chrome'), windows: 5, tabs: 44, saved: 10, savedTabs: 20, runs: 3, layout: 'list', json: null, budget: null, headed: false, only: null, page: 'popup', settle: 1500, width: 800, height: 600}
const usage = () => { console.error('usage: node tools/refresh-check/check.mjs [--ext <dir>] [--windows N] [--tabs N] [--saved N] [--saved-tabs N] [--layout list|blocks] [--runs N] [--settle ms] [--only <scenario>,...] [--page popup|tab] [--json <file>] [--budget <file>] [--headed]'); process.exit(2) }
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
	else if (a === '--page') opt.page = v()
	else usage()
}
const LAYOUTS = {blocks: 'blocks', list: 'vertical'}
if (!LAYOUTS[opt.layout] || !['popup', 'tab'].includes(opt.page) || !(opt.runs >= 1) || !(opt.windows >= 4) || !(opt.tabs >= 25)) usage()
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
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

// ------------------------------------------------------------------ the run
async function measure() {
	const dir = instrumented(opt.ext)
	const profile = mkdtempSync(join(tmpdir(), 'tmp-refresh-check-'))
	const browser = await launchBrowser(puppeteer, {
		headless: !opt.headed,
		executablePath: chromePath(),
		userDataDir: profile,
		enableExtensions: true,
		pipe: true,
		defaultViewport: null,
		protocolTimeout: 300000,
		// a muted browser reports no sound (the sound scenarios play at a volume nobody hears)
		ignoreDefaultArgs: ['--mute-audio'],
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
		const pageOf = async (url) => {
			const target = browser.targets().find((t) => t.type() === 'page' && t.url() === url)
			if (!target) throw new Error('fixture: no page for ' + url)
			return target.page()
		}
		const c = {api, win: ids[0], win2: ids[1], own: null, A: first[0].id, B: first[1].id, pageA: await pageOf(urls[0][0]), pages: {C: await pageOf(urls[1][0]), D: await pageOf(urls[2][0]), E: await pageOf(urls[3][0])}, n: 0, made: null, madeWin: null, dragSteps: 0, url: page, background: {focused: false},
			// the tab at `index` of the first window
			tabAt: (index) => api(async (windowId, index) => (await chrome.tabs.query({windowId, index}))[0].id, ids[0], index),
			drag: (from, to, o) => drag(popup, from, to, o)}
		await sleep(2000)

		// the toolbar button's real popup; opened again should it have closed
		let popup = null, metrics = null
		const alive = () => popup && !popup.isClosed()
		async function open() {
			if (opt.page === 'tab') {
				// the same page in a tab of its own, in its own window
				const url = 'chrome-extension://' + extId + '/popup.html'
				const opened = browser.waitForTarget((t) => t.url() === url, {timeout: 20000})
				c.own = await api(async (url) => (await chrome.windows.create({url, focused: true, width: 900, height: 800})).id, url)
				popup = await (await opened).asPage()
				metrics = () => popup.metrics()
				await sleep(3000)
				if (!(await popup.evaluate(() => !!window.__refreshProbe))) throw new Error('no probe in the page (popup.html not instrumented?)')
				return
			}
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

		// A real drag in the page, from one selector to another (tools/drag-check
		// has the long form): the mouse goes down and moves on the source, Chrome
		// starts the html5 drag, Input.setInterceptDrags hands it back here and
		// Input.dispatchDragEvent delivers a dragover every 24 px on the way.
		// o.cancel: let go outside the page, nothing dropped. Returns the dragovers.
		async function drag(p, from, to, o) {
			const cdp = await p.createCDPSession()
			const point = async (selector) => {
				const at = await p.evaluate((sel) => {
					const el = document.querySelector(sel)
					if (!el) return null
					el.scrollIntoView({block: 'nearest', inline: 'nearest'})
					const r = el.getBoundingClientRect()
					return {x: r.left + r.width * 0.3, y: r.top + r.height * 0.5}
				}, selector)
				if (!at) throw new Error('not on the page: ' + selector)
				return at
			}
			let steps = 0
			try {
				await cdp.send('Input.setInterceptDrags', {enabled: true})
				const src = await point(from)
				const intercepted = new Promise((ok, fail) => {
					const timer = setTimeout(() => fail(new Error('no drag started at ' + from)), 3000)
					cdp.once('Input.dragIntercepted', (e) => { clearTimeout(timer); ok(e.data) })
				})
				const mouse = (type, at, extra = {}) => cdp.send('Input.dispatchMouseEvent', {type, x: at.x, y: at.y, button: 'left', ...extra})
				await mouse('mouseMoved', src, {button: 'none'})
				await mouse('mousePressed', src, {buttons: 1, clickCount: 1})
				for (let i = 1; i <= 5; i++) await mouse('mouseMoved', {x: src.x + i * 3, y: src.y + i * 3}, {buttons: 1})
				const data = await intercepted
				const dst = await point(to)
				const dragEvent = (type, at) => cdp.send('Input.dispatchDragEvent', {type, x: at.x, y: at.y, data})
				const from0 = {x: src.x + 15, y: src.y + 15}
				await dragEvent('dragEnter', from0)
				const n = Math.max(1, Math.round(Math.hypot(dst.x - from0.x, dst.y - from0.y) / 24))
				for (let i = 1; i <= n; i++) {
					await dragEvent('dragOver', {x: from0.x + (dst.x - from0.x) * i / n, y: from0.y + (dst.y - from0.y) * i / n})
					await sleep(8)
				}
				for (let i = 0; i < 3; i++) { await dragEvent('dragOver', dst); await sleep(30) }
				steps = n + 3
				if (o.cancel) {
					const out = {x: -40, y: dst.y}
					await dragEvent('dragOver', out)
					await sleep(30)
					await dragEvent('dragCancel', out)
				} else await dragEvent('drop', dst)
				await mouse('mouseReleased', dst, {buttons: 0, clickCount: 1})
			} finally {
				await cdp.send('Input.setInterceptDrags', {enabled: false}).catch(() => {})
				await cdp.detach().catch(() => {})
			}
			return steps
		}

		for (let run = 0; run < opt.runs; run++) {
			for (const s of wanted) {
				c.n++
				if (!alive()) await open()
				await popup.evaluate(() => window.__refreshProbe.mark())
				const m0 = await metrics()
				c.dragSteps = 0
				await s.act(c)
				if (s.done) await s.done(c)
				await sleep(s.settle || opt.settle)
				if (!alive()) { notes.push(s.name + ': the popup closed (run ' + run + ')'); runs[s.name].push(null); continue }
				const m1 = await metrics()
				const r = row(await popup.evaluate(() => window.__refreshProbe.take()), m0, m1)
				r.seen = !s.expect || Object.keys(r.events).some((k) => s.expect.test(k))
				if (s.drag) r.dragSteps = c.dragSteps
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
let wanted
try { wanted = pick(opt.only, (s) => opt.page === 'tab' || !s.tabOnly) } catch (e) { console.error(e.message); process.exit(2) }
const started = Date.now()
try {
	const {runs, notes} = await measure()
	const {results, failed} = report(wanted, runs, notes, opt)
	if (opt.json) writeFileSync(opt.json, JSON.stringify({opt, results}, null, 1))
	console.log((failed ? 'FAIL' : 'ok') + ' (' + Math.round((Date.now() - started) / 1000) + ' s)')
	if (failed) process.exitCode = 1
} catch (e) {
	console.error(e)
	process.exitCode = 1
} finally {
	server.close()
}
