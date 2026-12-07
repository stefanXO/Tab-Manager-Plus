// close-check: a change to the saved windows made right before the Tab
// Manager page closes is kept (build/chrome, headless Chrome).
//
// node tools/close-check/check.mjs [--repeat N] [--only <substring>]
//
// A delete of a saved window (or of saved tabs) waits for its Undo countdown
// and a typed name waits a moment after the last key; the page closing first
// must not lose them. Each case makes the change and closes the page in the
// same script (no time for anything after it), then reads storage.local: the
// change must be there within 3 s. In the own tab, in popup.html?popup in a
// tab, in the pop-out window (a popup-type window) and in the toolbar
// button's real popup. Every case runs N times (default 10), reported as
// passes/N. Exits 1 on any failure.
//
// Its own headless Chrome for Testing (as tools/drag-check) with a fresh
// temporary profile; never a running Chrome, never a visible window.

import {createServer} from 'node:http'
import {existsSync, readdirSync, readFileSync, writeFileSync, cpSync, mkdtempSync, rmSync} from 'node:fs'
import {tmpdir, homedir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const extDir = join(root, 'build', 'chrome')
const argv = process.argv.slice(2)
const val = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null }
const repeat = Math.max(1, Number(val('--repeat')) || 10)
const only = val('--only')
// the cases that keep the page open (Undo, the countdown, a stopped worker,
// held writes) take 10 s and more each: they run --repeat-keep times
// (default: --repeat, at most 3), and the report says so
const repeatKeep = Math.max(1, Number(val('--repeat-keep')) || Math.min(repeat, 3))
// the modifier of Undo (Ctrl+Z / Cmd+Z), the selection click and the delete key
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
if (!existsSync(join(extDir, 'manifest.json'))) { console.error('no build/chrome: run `node build.mjs` first'); process.exit(2) }

function chromePath() {
	const pinned = join(homedir(), '.cache', 'puppeteer', 'chrome')
	const exes = existsSync(pinned) ? readdirSync(pinned).sort().reverse().flatMap((d) => [
		join(pinned, d, 'chrome-win64', 'chrome.exe'),
		join(pinned, d, 'chrome-linux64', 'chrome'),
		join(pinned, d, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
		join(pinned, d, 'chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
	]) : []
	const found = [process.env.CHROME_PATH, ...exes].filter(Boolean).find((p) => existsSync(p))
	if (!found) throw new Error('no Chrome for Testing found: npx @puppeteer/browsers install chrome@stable, or set CHROME_PATH')
	return found
}

const server = createServer((req, res) => {
	const name = decodeURIComponent(new URL(req.url, 'http://x').pathname.replace(/^\/p\//, '')).replace(/[<&]/g, '')
	res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'})
	res.end('<!doctype html><title>' + name + '</title><body>' + name)
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const page = (name) => 'http://127.0.0.1:' + server.address().port + '/p/' + encodeURIComponent(name)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const puppeteer = (await import('puppeteer-core')).default
const profile = mkdtempSync(join(tmpdir(), 'tmp-close-check-'))
const browser = await puppeteer.launch({headless: true, executablePath: chromePath(), userDataDir: profile, enableExtensions: true, pipe: true,
	defaultViewport: null, args: ['--window-size=1200,1000', '--no-first-run', '--no-default-browser-check']})
const results = []
// the copy of build/chrome the checks install (see the install below)
let extCopy = ''
try {
	// system.display.getInfo() crashes headless Chrome on Windows (Chrome
	// 154): the whole browser goes. Since 7.1.0 the permission is required, so
	// the popup asks for the monitors at once. Installed here is a copy
	// without it, as an install that never granted the permission was before
	// (as tools/drag-check does).
	extCopy = mkdtempSync(join(tmpdir(), 'tmp-close-check-ext-'))
	cpSync(extDir, extCopy, {recursive: true})
	const manifest = JSON.parse(readFileSync(join(extCopy, 'manifest.json'), 'utf8'))
	manifest.permissions = (manifest.permissions || []).filter((x) => x !== 'system.display')
	writeFileSync(join(extCopy, 'manifest.json'), JSON.stringify(manifest, null, '\t'))
	const extId = await browser.installExtension(extCopy)
	const ext = 'chrome-extension://' + extId
	const ctl = await browser.newPage()
	await ctl.goto(ext + '/LICENSE.md')
	const api = (fn, ...args) => ctl.evaluate(fn, ...args)

	async function fixture() {
		await api(async () => {
			const me = await chrome.tabs.getCurrent()
			for (const w of await chrome.windows.getAll()) if (w.id !== me.windowId) await chrome.windows.remove(w.id)
		})
		await api(async (urls) => { for (const url of urls) await chrome.windows.create({url, focused: false, width: 900, height: 700}) },
			[[page('Alpha'), page('Bravo'), page('Charlie')], [page('Delta'), page('Echo'), page('Foxtrot')]])
		const now = Date.now()
		const tab = (index, title) => ({id: 9000 + index, index, windowId: 900, title, url: page(title), active: index === 0, pinned: false, incognito: false, status: 'complete'})
		const saved = (id, name, titles, order) => ({id, name, color: 'default', customName: true, incognito: false, date: now - 864e5, sessionStartTime: now - 864e5, order,
			tabs: titles.map((t, i) => tab(i, t)), windowsInfo: {id: 900, focused: false, incognito: false, type: 'normal', state: 'normal', left: 0, top: 0, width: 900, height: 700}})
		await api(async (values) => { await chrome.storage.local.clear(); await chrome.storage.local.set(values) }, {
			layout: 'blocks', animations: false, tabactions: true, sessionsFeature: true, theme: 'light',
			sessions: {s1: saved('s1', 'Reading', ['Hotel', 'India', 'Juliett', 'Kilo'], 0), s2: saved('s2', 'Taxes', ['Lima', 'Mike', 'November'], 1)},
		})
		await api(async () => { for (let i = 0; i < 100; i++) { if ((await chrome.tabs.query({})).every((t) => t.status === 'complete')) return; await new Promise((r) => setTimeout(r, 50)) } })
	}

	async function open(mode) {
		let p
		if (mode === 'action') {
			const opened = browser.waitForTarget((t) => t.url().includes('/popup.html?popup'), {timeout: 10000})
			await ctl.bringToFront()
			for (let i = 0; ; i++) {
				const error = await api(async () => {
					const me = await chrome.tabs.getCurrent()
					await chrome.windows.update(me.windowId, {focused: true})
					return chrome.action.openPopup().then(() => '', (e) => e.message)
				})
				if (!error) break
				if (i === 20) throw new Error(error)
				await sleep(100)
			}
			p = await (await opened).asPage()
		} else if (mode === 'popout') {
			const opened = browser.waitForTarget((t) => t.url().includes('/popup.html?popout'), {timeout: 10000})
			await api(async (url) => chrome.windows.create({url, type: 'popup', width: 900, height: 800}), ext + '/popup.html?popout=true')
			p = await (await opened).asPage()
		} else {
			p = await browser.newPage()
			await p.goto(ext + '/popup.html' + (mode === 'small' ? '?popup' : ''))
		}
		await p.waitForSelector('#session-s2 .tab', {timeout: 10000})
		await p.waitForFunction(() => !document.querySelector('.enter') && document.getAnimations().every((a) => a.playState !== 'running'), {timeout: 10000})
		return p
	}

	// runs `change` in the page and closes it in the same script: the real
	// popup with window.close(), the others by removing their own tab
	// (a string: the extension's CSP refuses new Function in the page)
	const closeWith = (p, change, mode) => p.evaluate(`(async () => {
		${change};
		if (${mode === 'action'}) { window.close(); return }
		const me = await chrome.tabs.getCurrent()
		void chrome.tabs.remove(me.id)
	})()`).catch(() => {})

	async function storedSoon(test) {
		let got
		for (const t0 = Date.now(); Date.now() - t0 < 3000; await sleep(100)) {
			got = await api(async () => (await chrome.storage.local.get('sessions')).sessions)
			if (test(got)) return null
		}
		return got
	}
	const titles = (s) => s ? [...s.tabs].sort((a, b) => a.index - b.index).map((t) => t.title) : null

	const cases = []
	for (const mode of ['tab', 'small', 'popout', 'action']) {
		cases.push({name: 'delete saved window, close at once (' + mode + ')', mode,
			change: `document.querySelector('#session-s2 .tabaction.delete').click()`,
			ok: (s) => s && !s.s2 && !!s.s1, show: (s) => Object.keys(s || {})})
	}
	cases.push({name: 'delete a saved tab (Ctrl+click, Ctrl+Delete), close at once (tab)', mode: 'tab',
		prepare: async (p) => {
			const el = await p.$('#session-s2 .tab:nth-child(3)')
			await p.keyboard.down(MOD); await el.click(); await p.keyboard.up(MOD)
			await p.waitForFunction(() => document.querySelectorAll('#session-s2 .tab.selected').length === 1, {timeout: 3000})
		},
		// real keys, then the close right after them
		act: async (p) => { await p.keyboard.down(MOD); await p.keyboard.press('Delete'); await p.keyboard.up(MOD) },
		change: ``,
		ok: (s) => s && JSON.stringify(titles(s.s2)) === JSON.stringify(['Lima', 'November']), show: (s) => titles(s && s.s2)})
	for (const mode of ['tab', 'action']) {
		cases.push({name: 'type a saved window name, close at once (' + mode + ')', mode,
			prepare: async (p) => { await p.click('#session-s2 .windowName'); await p.waitForSelector('.window-name-input', {timeout: 3000}) },
			change: `const i = document.querySelector('.window-name-input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Receipts'); i.dispatchEvent(new Event('input', {bubbles: true}))`,
			ok: (s) => s && s.s2 && s.s2.name === 'Receipts', show: (s) => s && s.s2 && s.s2.name})
	}
	// a colour picked right after typing a name: the typed name leaves the
	// journal with that write (it would put the old colour back on close)
	cases.push({name: 'type a name, pick a colour at once: journal emptied (tab)', mode: 'tab', keep: true,
		prepare: async (p) => { await p.click('#session-s2 .windowName'); await p.waitForSelector('.window-name-input', {timeout: 3000}) },
		change: `const i = document.querySelector('.window-name-input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Receipts'); i.dispatchEvent(new Event('input', {bubbles: true})); document.querySelector('.colors-box .color5').click()`,
		after: async () => {
			await sleep(1500)
			const st = await api(async () => chrome.storage.local.get(null))
			const journals = Object.keys(st).filter((k) => k.startsWith('pendingWrites:') && (st[k].deletes.length || st[k].edits.length))
			if (st.sessions.s2.name !== 'Receipts' || st.sessions.s2.color !== 'color5') return 'stored ' + st.sessions.s2.name + ' / ' + st.sessions.s2.color
			return journals.length ? 'journal left: ' + JSON.stringify(journals.map((k) => st[k])) : null
		}})
	// the browser refuses the write of a typed name: the name stays in the
	// journal (for the next try, and for the background when the page closes)
	cases.push({name: 'a refused name write keeps the typed name in the journal (tab)', mode: 'tab', keep: true,
		prepare: async (p) => { await p.click('#session-s2 .windowName'); await p.waitForSelector('.window-name-input', {timeout: 3000}) },
		change: `const set = chrome.storage.local.set.bind(chrome.storage.local); chrome.storage.local.set = (v, ...rest) => 'sessions' in v ? Promise.reject(new Error('QUOTA_BYTES quota exceeded')) : set(v, ...rest); const i = document.querySelector('.window-name-input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Receipts'); i.dispatchEvent(new Event('input', {bubbles: true}))`,
		after: async () => {
			await sleep(1500)
			const st = await api(async () => chrome.storage.local.get(null))
			const edits = Object.keys(st).filter((k) => k.startsWith('pendingWrites:')).flatMap((k) => st[k].edits.map((e) => e.name))
			if (st.sessions.s2.name === 'Receipts') return 'the write was not refused'
			return edits.includes('Receipts') ? null : 'typed name gone from the journal: ' + JSON.stringify(edits)
		}})
	// the Undo still works, and the delete is still written when its countdown ends
	cases.push({name: 'Undo brings the saved window back, nothing written meanwhile (tab)', mode: 'tab', keep: true,
		change: `document.querySelector('#session-s2 .tabaction.delete').click()`,
		after: async (p) => {
			await p.waitForSelector('.notice.undo button, .notice.undo .notice-undo', {timeout: 3000}).catch(() => null)
			await sleep(300)
			const mid = await api(async () => Object.keys((await chrome.storage.local.get('sessions')).sessions))
			if (mid.join() !== 's1,s2') return 'written before the countdown ended: ' + mid
			await p.keyboard.down(MOD); await p.keyboard.press('z'); await p.keyboard.up(MOD)
			await sleep(9000)
			const st = await api(async () => chrome.storage.local.get(null))
			const journals = Object.keys(st).filter((k) => k.startsWith('pendingWrites:') && (st[k].deletes.length || st[k].edits.length))
			if (Object.keys(st.sessions).join() !== 's1,s2') return 'Taxes gone after Undo: ' + Object.keys(st.sessions)
			if (journals.length) return 'journal left: ' + JSON.stringify(journals.map((k) => st[k]))
			const shown = await p.evaluate(() => !!document.querySelector('#session-s2'))
			return shown ? null : 'Taxes not shown after Undo'
		}})
	cases.push({name: 'the countdown ends with the page open: written, journal emptied (tab)', mode: 'tab', keep: true,
		change: `document.querySelector('#session-s2 .tabaction.delete').click()`,
		after: async (p) => {
			await sleep(9500)
			const st = await api(async () => chrome.storage.local.get(null))
			const journals = Object.keys(st).filter((k) => k.startsWith('pendingWrites:') && (st[k].deletes.length || st[k].edits.length))
			if (Object.keys(st.sessions).join() !== 's1') return 'stored after the countdown: ' + Object.keys(st.sessions)
			return journals.length ? 'journal left: ' + JSON.stringify(journals.map((k) => st[k])) : null
		}})

	// the background's part alone: a journal whose port closes is applied, and
	// removed (here the page never wrote the change itself)
	cases.push({name: 'the background applies a journal once its port closes', direct: true, run: async () => {
		await fixture()
		const left = await api(async () => {
			const owner = 'check' + Math.random().toString(36).slice(2)
			const port = chrome.runtime.connect({name: 'pending-writes:' + owner + ':1'})
			await chrome.storage.local.set({['pendingWrites:' + owner]: {deletes: [{id: 's2', name: 'Taxes', tabs: 3}, {id: 's1', name: 'Reading', tabs: 1, indexes: [1]}],
				edits: [{id: 's1', name: 'Renamed', color: 'color3', customName: true}]}})
			await new Promise((r) => setTimeout(r, 200))
			const before = Object.keys((await chrome.storage.local.get('sessions')).sessions).join()
			port.disconnect()
			for (let i = 0; i < 30; i++) {
				await new Promise((r) => setTimeout(r, 100))
				const st = await chrome.storage.local.get(null)
				if (!st['pendingWrites:' + owner] && !st.sessions.s2) return {before, after: Object.keys(st.sessions).join(), s1: st.sessions.s1.tabs.map((t) => t.title), name: st.sessions.s1.name}
			}
			return {before, timeout: JSON.stringify(await chrome.storage.local.get(null)).slice(0, 300)}
		})
		const want = {before: 's1,s2', after: 's1', s1: ['Hotel', 'Juliett', 'Kilo'], name: 'Renamed'}
		return JSON.stringify(left) === JSON.stringify(want) ? null : 'got ' + JSON.stringify(left)
	}})

	// the service worker is stopped while a delete counts down (Chrome stops an
	// idle one after 30 s): the page opens a new port (next epoch), its journal
	// stays where it is (one owner per page), the new background applies it
	// once the page closes
	cases.push({name: 'service worker stopped during the countdown, then the page closes (tab)', mode: 'tab', keep: true,
		change: `document.querySelector('#session-s2 .tabaction.delete').click()`,
		after: async (p) => {
			await sleep(300)
			const journals = async () => { const st = await api(async () => chrome.storage.local.get(null)); return Object.keys(st).filter((k) => k.startsWith('pendingWrites:')).map((k) => st[k].deletes.length) }
			const before = await journals()
			const cdp = await ctl.createCDPSession()
			const versions = []
			cdp.on('ServiceWorker.workerVersionUpdated', (e) => versions.push(...e.versions))
			await cdp.send('ServiceWorker.enable')
			await sleep(300)
			const running = versions.filter((v) => v.scriptURL.startsWith(ext) && v.runningStatus === 'running')
			if (!running.length) return 'no running service worker of the extension'
			for (const v of running) await cdp.send('ServiceWorker.stopWorker', {versionId: v.versionId})
			await sleep(1500)
			await cdp.detach()
			const moved = await journals()
			await p.close()
			const st = await storedSoon((x) => x && !x.s2)
			if (st !== null) return 'not stored after the close: ' + Object.keys(st)
			if (JSON.stringify(before) !== '[1]' || JSON.stringify(moved) !== '[1]') return 'journals before ' + JSON.stringify(before) + ', after the worker stopped ' + JSON.stringify(moved)
			return null
		}})

	// Undo, then the page closes before the write that empties the journal
	// lands (Firefox may drop it): the background was told on the port, the
	// saved window stays. The page's storage writes are held back here.
	cases.push({name: 'Undo, then close before the journal is emptied: the window stays (tab)', mode: 'tab', keep: true,
		change: `document.querySelector('#session-s2 .tabaction.delete').click()`,
		after: async (p) => {
			await p.waitForSelector('.notice.undo', {timeout: 3000})
			await sleep(300)
			const before = await api(async () => { const st = await chrome.storage.local.get(null); return Object.keys(st).filter((k) => k.startsWith('pendingWrites:') && st[k].deletes.length).length })
			if (before !== 1) return 'journal with the delete not stored: ' + before
			await p.evaluate(() => { chrome.storage.local.set = () => new Promise(() => {}) })
			await p.keyboard.down(MOD); await p.keyboard.press('z'); await p.keyboard.up(MOD)
			await sleep(100)
			await p.close()
			await sleep(2500)
			const st = await api(async () => chrome.storage.local.get(null))
			const left = Object.keys(st).filter((k) => k.startsWith('pendingWrites:'))
			if (!st.sessions.s2) return 'Taxes deleted after Undo'
			return left.length ? 'journal left: ' + left : null
		}})
	cases.push({name: 'the background skips a delete taken back on the port', direct: true, run: async () => {
		await fixture()
		const left = await api(async () => {
			const owner = 'check' + Math.random().toString(36).slice(2)
			const port = chrome.runtime.connect({name: 'pending-writes:' + owner + ':1'})
			await chrome.storage.local.set({['pendingWrites:' + owner]: {deletes: [{id: 's2', name: 'Taxes', tabs: 3, token: 'tk-' + owner}], edits: [], at: Date.now()}})
			port.postMessage({withdraw: ['tk-' + owner]})
			await new Promise((r) => setTimeout(r, 200))
			port.disconnect()
			for (let i = 0; i < 30; i++) {
				await new Promise((r) => setTimeout(r, 100))
				const st = await chrome.storage.local.get(null)
				if (!st['pendingWrites:' + owner]) return Object.keys(st.sessions).join()
			}
			return 'journal not removed'
		})
		return left === 's1,s2' ? null : 'got ' + left
	}})
	// a journal the background never heard close (left while it was not
	// running): applied a moment after the background starts again
	cases.push({name: 'a journal no port owns is applied after the background restarts', direct: true, run: async () => {
		await fixture()
		const owner = 'orphan' + Math.random().toString(36).slice(2)
		await api(async (owner) => chrome.storage.local.set({['pendingWrites:' + owner]: {deletes: [{id: 's2', name: 'Taxes', tabs: 3}], edits: [], at: Date.now()}}), owner)
		const cdp = await ctl.createCDPSession()
		const versions = []
		cdp.on('ServiceWorker.workerVersionUpdated', (e) => versions.push(...e.versions))
		await cdp.send('ServiceWorker.enable')
		await sleep(300)
		for (const v of versions.filter((v) => v.scriptURL.startsWith(ext) && v.runningStatus === 'running')) await cdp.send('ServiceWorker.stopWorker', {versionId: v.versionId})
		await sleep(1000)
		await cdp.detach()
		// wakes the background
		await api(async () => { try { await chrome.runtime.sendMessage({ping: true}) } catch {} })
		for (let i = 0; i < 30; i++) {
			await sleep(500)
			const st = await api(async () => chrome.storage.local.get(null))
			if (!st['pendingWrites:' + owner] && !st.sessions.s2) return null
		}
		return 'not applied 15 s after the background started'
	}})

	for (const c of cases) {
		if (only && !c.name.includes(only)) continue
		let pass = 0
		let first = null
		const n = c.keep ? repeatKeep : repeat
		for (let i = 0; i < n; i++) {
			let fail = null
			try {
				if (c.direct) { fail = await c.run(); if (fail) { if (!first) first = fail } else pass++; continue }
				await fixture()
				const p = await open(c.mode)
				if (c.prepare) await c.prepare(p)
				if (c.keep) {
					await p.evaluate(c.change)
					fail = await c.after(p)
					await p.close().catch(() => {})
				} else {
					if (c.act) await c.act(p)
					await closeWith(p, c.change, c.mode)
					const got = await storedSoon(c.ok)
					if (got !== null) fail = 'not stored 3 s after the close: ' + JSON.stringify(c.show(got))
				}
			} catch (e) {
				fail = String(e && e.message || e)
			}
			if (fail) { if (!first) first = fail } else pass++
		}
		const r = {name: c.name, pass, n, first}
		results.push(r)
		console.log((pass === n ? 'PASS ' : 'FAIL ') + pass + '/' + n + '  ' + c.name + (first ? '  - ' + first.slice(0, 200) : ''))
	}
} finally {
	await browser.close().catch(() => {})
	server.close()
	try { rmSync(profile, {recursive: true, force: true}) } catch {}
	if (extCopy) try { rmSync(extCopy, {recursive: true, force: true}) } catch {}
}
const failed = results.filter((r) => r.pass !== r.n).length
console.log('\n' + (results.length - failed) + ' of ' + results.length + ' cases passed every run (' + repeat + ' runs each, ' + repeatKeep + ' for the cases that keep the page open)')
process.exit(failed ? 1 : 0)
