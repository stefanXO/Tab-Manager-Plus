// refresh-check in Firefox: the same scenarios (scenarios.mjs) against
// build/firefox, with the page in a tab of its own.
//
// node tools/refresh-check/firefox.mjs [--windows 5] [--tabs 44] [--saved 10]
//      [--saved-tabs 20] [--layout list|blocks] [--runs 3] [--only title,load]
//      [--json <file>] [--budget <file>] [--headed]
//
// Starts its own Firefox (FIREFOX_PATH, or the usual install place) on a
// throwaway profile, through the Marionette driver of tools/firefox-check, and
// loads a COPY of build/firefox with probe.js as a temporary add-on. Firefox
// has no way to hold the toolbar popup open from outside, and no drag that a
// script can make, so: own tab only, no drag scenarios, and no layout or
// main-thread counters (those columns stay empty).
//
// It never touches your own Firefox or its profile.

import {cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {pick, row, report} from './scenarios.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..', '..')
const argv = process.argv.slice(2)
const opt = {ext: join(root, 'build', 'firefox'), windows: 5, tabs: 44, saved: 10, savedTabs: 20, runs: 3, layout: 'list', json: null, budget: null, headed: false, only: null, page: 'tab', settle: 1500, width: 800, height: 600}
const usage = () => { console.error('usage: node tools/refresh-check/firefox.mjs [--ext <dir>] [--windows N] [--tabs N] [--saved N] [--saved-tabs N] [--layout list|blocks] [--runs N] [--settle ms] [--only <scenario>,...] [--json <file>] [--budget <file>] [--headed]'); process.exit(2) }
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
if (!LAYOUTS[opt.layout] || !(opt.runs >= 1) || !(opt.windows >= 4) || !(opt.tabs >= 25)) usage()
if (!existsSync(join(opt.ext, 'manifest.json'))) { console.error('no ' + opt.ext + ': run `node build.mjs --firefox` first'); process.exit(2) }
if (!process.env.FIREFOX_PATH) {
	const found = ['C:/Program Files/Mozilla Firefox/firefox.exe', '/Applications/Firefox.app/Contents/MacOS/firefox', '/usr/bin/firefox'].find((p) => existsSync(p))
	if (!found) { console.error('no Firefox found; set FIREFOX_PATH'); process.exit(2) }
	process.env.FIREFOX_PATH = found
}
// Firefox 162 wants this next to --remote-allow-system-access before its UI code can be reached
process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = '1'
// after FIREFOX_PATH is set: the driver reads it when it loads
const {Harness, Page, EXT, sleep} = await import('../firefox-check/lib.mjs')

let wanted
try { wanted = pick(opt.only, (s) => !s.drag) } catch (e) { console.error(e.message); process.exit(2) }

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

async function measure() {
	const dir = instrumented(opt.ext)
	const profile = join(mkdtempSync(join(tmpdir(), 'tmp-refresh-check-ff-')), 'profile')
	const h = new Harness({headless: !opt.headed, profile, extPath: dir, port: 2879})
	const runs = Object.fromEntries(wanted.map((s) => [s.name, []]))
	const notes = []
	try {
		await h.start()
		// the control page: an extension page. Firefox 162 no longer lets the driver
		// navigate to one; the browser's own UI code still may
		try { await h.openControl() } catch (e) {
			if (!/not allowed in this context|unsupported operation/.test(String(e.message))) throw e
			await h.m.setContext('content')
			h.ctl = (await h.m.handles())[0]
			await h.m.switchTo(h.ctl, false)
			await h.chrome('window.gBrowser.selectedBrowser.fixupAndLoadURIString(arguments[0], {triggeringPrincipal: window.Services.scriptSecurityManager.getSystemPrincipal()}); return null', EXT + '/PRIVACY.md')
			for (let i = 0; i < 50 && !String(await h.m.url()).startsWith(EXT); i++) await sleep(100)
			await sleep(300)
		}
		// a function over `chrome` and its arguments, run in the control page
		const api = (fn, ...args) => h.api('const chrome = B; return await (' + fn + ')(...A)', args)

		const urls = Array.from({length: opt.windows}, (_, w) => Array.from({length: opt.tabs}, (_, i) => h.page('Open ' + (w + 1) + '.' + (i + 1) + ' tab number ' + (w * opt.tabs + i + 1))))
		const ids = []
		for (const url of urls) ids.push(await api(async (url) => (await chrome.windows.create({url, width: 900, height: 700})).id, url))
		await api(async (want) => {
			for (let i = 0; i < 1200; i++) {
				const t = await chrome.tabs.query({})
				if (t.length >= want && t.every((x) => x.status === 'complete' || x.discarded)) return
				await new Promise((r) => setTimeout(r, 100))
			}
		}, opt.windows * opt.tabs + 1)
		// every window's first tab is the active one; all others asleep but the first window's second tab
		await api(async (ids) => {
			for (const [w, id] of ids.entries()) {
				const tabs = await chrome.tabs.query({windowId: id})
				const first = tabs.find((t) => t.index === 0)
				if (!first.active) await chrome.tabs.update(first.id, {active: true})
				await chrome.tabs.discard(tabs.filter((t) => t.index > 0 && !(w === 0 && t.index === 1)).map((t) => t.id))
			}
		}, ids)
		const now = Date.now()
		const sessions = {}
		for (let s = 0; s < opt.saved; s++) {
			const id = 's' + s
			sessions[id] = {id, name: 'Saved ' + (s + 1), color: 'color' + (s % 15 + 1), customName: true, incognito: false, date: now - (s + 1) * 864e5,
				sessionStartTime: now - (s + 1) * 864e5, order: s,
				tabs: Array.from({length: opt.savedTabs}, (_, i) => ({id: 90000 + s * 1000 + i, index: i, windowId: 9000 + s, title: 'Saved ' + (s + 1) + '.' + (i + 1), url: h.page('Saved ' + (s + 1) + '.' + (i + 1)),
					active: i === 0, pinned: false, audible: false, discarded: false, highlighted: i === 0, incognito: false, status: 'complete'})),
				windowsInfo: {id: 9000 + s, focused: false, incognito: false, type: 'normal', state: 'normal', left: 0, top: 0, width: 900, height: 700}}
		}
		await api(async (values) => { await chrome.storage.local.set(values) },
			{layout: LAYOUTS[opt.layout], theme: 'dark', animations: true, windowTitles: true, tabactions: true, sessionsFeature: true, tabWidth: opt.width, tabHeight: opt.height, sessions})
		const first = await api(async (windowId) => (await chrome.tabs.query({windowId})).sort((a, b) => a.index - b.index).map((t) => ({id: t.id, url: t.url, active: t.active, discarded: t.discarded})), ids[0])
		if (!first[0].active || first[1].discarded) throw new Error('fixture: the first window\'s first tab is not its active one, or its second tab is asleep')
		const counts = await api(async () => [(await chrome.windows.getAll()).length, (await chrome.tabs.query({})).length, (await chrome.tabs.query({discarded: true})).length])
		console.log('Firefox ' + h.version + ': ' + counts[0] + ' windows (one is the control page), ' + counts[1] + ' tabs (' + counts[2] + ' asleep), ' + opt.saved + ' saved windows with ' + opt.saved * opt.savedTabs + ' saved tabs, layout ' + LAYOUTS[opt.layout])

		// tab A's page, and the page under test in a window of its own
		// in the page's own scope (the driver's scripts run in a sandbox next to it)
		const pageOf = async (url, windowId) => {
			const page = new Page(h, await h.handleFor(url), windowId)
			return {evaluate: (fn, arg) => page.ev('window.eval(arguments[0]); return null', 'void (' + fn + ')(' + JSON.stringify(arg ?? null) + ')')}
		}
		const pageA = await pageOf(first[0].url, ids[0])
		const pages = {C: await pageOf(urls[1][0], ids[1]), D: await pageOf(urls[2][0], ids[2]), E: await pageOf(urls[3][0], ids[3])}
		const own = await h.newWindow(EXT + '/popup.html', {width: 900, height: 800})
		const popup = new Page(h, own.handle, own.windowId)
		await sleep(3000)
		if (!(await popup.ev('return !!window.wrappedJSObject.__refreshProbe'))) throw new Error('no probe in the page (popup.html not instrumented?)')
		const c = {api, win: ids[0], win2: ids[1], own: own.windowId, A: first[0].id, B: first[1].id, n: 0, made: null, madeWin: null, dragSteps: 0,
			url: (name) => h.page(name), background: {},
			pageA, pages}

		for (let run = 0; run < opt.runs; run++) {
			for (const s of wanted) {
				c.n++
				await popup.ev('window.wrappedJSObject.__refreshProbe.mark(); return null')
				await s.act(c)
				if (s.done) await s.done(c)
				await sleep(s.settle || opt.settle)
				const r = row(JSON.parse(await popup.ev('return window.wrappedJSObject.__refreshProbe.takeJSON()')), null, null)
				r.seen = !s.expect || Object.keys(r.events).some((k) => s.expect.test(k))
				runs[s.name].push(r)
				if (s.undo) { await s.undo(c); await sleep(opt.settle) }
			}
		}
	} finally {
		await h.stop().catch(() => {})
		rmSync(dir, {recursive: true, force: true})
		rmSync(dirname(profile), {recursive: true, force: true, maxRetries: 5})
	}
	return {runs, notes}
}

const started = Date.now()
try {
	const {runs, notes} = await measure()
	// what one browser reports and another does not (sound, an icon from a page without one) is not a failure here
	const {results, failed} = report(wanted.map((s) => ({...s, optional: true})), runs, notes, opt)
	if (opt.json) writeFileSync(opt.json, JSON.stringify({opt, results}, null, 1))
	console.log((failed ? 'FAIL' : 'ok') + ' (' + Math.round((Date.now() - started) / 1000) + ' s)')
	if (failed) process.exitCode = 1
} catch (e) {
	console.error(e)
	process.exitCode = 1
}
