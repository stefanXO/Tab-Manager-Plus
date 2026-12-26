// node tools/browser-targets/restore-active.mjs
// Which tab a restored saved window shows, on the browser in CHROME_PATH
// (Edge, Chrome, Chrome for Testing). Sends the worker the restore command
// for nine saved windows and reads the tabs of the window it made: no new
// tab page may be left, and the tab the saved window had active must be the
// active one; when there is none, or it cannot open, the one Chrome shows.
// Edge needs the second half (see edge.md). Needs build/chrome (npm run
// build). Headless, throwaway profile. Exit 1 on any failure.
import puppeteer from 'puppeteer-core'
import {cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {launchBrowser} from '../chrome-launch.mjs'
const exe = process.env.CHROME_PATH
if (!exe || !existsSync(exe)) { console.error('set CHROME_PATH to the browser to check'); process.exit(2) }
const extDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'build', 'chrome')
if (!existsSync(join(extDir, 'manifest.json'))) { console.error('no build/chrome: run `npm run build` first'); process.exit(2) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await launchBrowser(puppeteer, {executablePath: exe, headless: true, enableExtensions: true, pipe: true,
	args: ['--no-first-run', '--no-default-browser-check']})
let bad = 0
let extCopy = ''
try {
	console.log(await browser.version())
	// a copy without system.display, as in drag-check: its getInfo() crashes
	// headless Chrome on Windows (Chrome 154)
	extCopy = mkdtempSync(join(tmpdir(), 'tmp-restore-active-ext-'))
	cpSync(extDir, extCopy, {recursive: true})
	const manifest = JSON.parse(readFileSync(join(extCopy, 'manifest.json'), 'utf8'))
	manifest.permissions = (manifest.permissions || []).filter((x) => x !== 'system.display')
	writeFileSync(join(extCopy, 'manifest.json'), JSON.stringify(manifest, null, '\t'))
	const id = await browser.installExtension(extCopy)
	const ctl = await browser.newPage()
	await ctl.goto('chrome-extension://' + id + '/LICENSE.md')
	const page = (name) => 'data:text/html,<title>' + name + '</title>' + name
	const tabs = (names, active, bad) => names.map((n, i) => ({url: n === bad ? 'javascript:void(0)' : page(n), title: n, active: n === active, pinned: false, index: i}))
	const session = (t) => ({tabs: t, windowsInfo: {left: 40, top: 40, width: 900, height: 600, incognito: false, type: 'normal', state: 'normal'},
		name: '', color: 'default', date: 1, sessionStartTime: 1, id: 's' + Math.random(), customName: false, incognito: false})
	const cases = [
		['whole window, middle tab was active', tabs(['A', 'B', 'C'], 'B'), null, 'B'],
		['whole window, last tab was active', tabs(['A', 'B', 'C'], 'C'), null, 'C'],
		['whole window, no tab marked active', tabs(['A', 'B', 'C'], null), null, 'C'],
		['whole window, the active tab (middle) cannot open', tabs(['A', 'B', 'C'], 'B', 'B'), null, 'C'],
		['whole window, the active tab (first) cannot open', tabs(['A', 'B', 'C'], 'A', 'A'), null, 'B'],
		['five tabs, the active third cannot open', tabs(['A', 'B', 'C', 'D', 'E'], 'C', 'C'), null, 'D'],
		['one saved tab clicked (C, not the active one)', tabs(['A', 'B', 'C'], 'A'), 2, 'C'],
		['one saved tab clicked (B), C was active', tabs(['A', 'B', 'C'], 'C'), 1, 'B'],
		['five tabs, fourth was active', tabs(['A', 'B', 'C', 'D', 'E'], 'D'), null, 'D'],
	]
	for (const [name, t, tabId, want] of cases) {
		const got = await ctl.evaluate(async (s, tabId) => {
			const w = await chrome.runtime.sendMessage({command: 'create_window_with_session_tabs', session: s, tab_id: tabId, screen: null, displays: null})
			await new Promise((r) => setTimeout(r, 1200))
			const tabs = await chrome.tabs.query({windowId: w})
			const out = tabs.map((t) => (t.active ? '*' : '') + (t.title || t.url || t.pendingUrl).slice(0, 30))
			await chrome.windows.remove(w)
			return out
		}, session(t), tabId)
		const active = (got.find((g) => g.startsWith('*')) || '').slice(1)
		const stray = got.some((g) => /newtab|New Tab|new tab/i.test(g))
		const ok = !stray && active === want
		if (!ok) bad++
		console.log(JSON.stringify({case: name, tabs: got, want, ok}))
		await sleep(300)
	}
} finally { await browser.close(); if (extCopy) try { rmSync(extCopy, {recursive: true, force: true}) } catch {} }
console.log(bad ? bad + ' case(s) not as wanted' : 'all cases as wanted')
process.exit(bad ? 1 : 0)
