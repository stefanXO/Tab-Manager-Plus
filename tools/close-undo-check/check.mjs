// close-undo-check: closing open tabs and windows from the popup, and Undo
// (src/helpers/closeUndo.ts, #362), against the built extension.
//
// node tools/close-undo-check/check.mjs [--only address,sessions,ask]
//
// Starts its own headless Chrome (as tools/click-check does: Chrome for
// Testing from ~/.cache/puppeteer, or CHROME_PATH) with a fresh profile per
// mode, installs a copy of build/chrome, opens two windows of local pages and
// the popup as popup.html?popup. It closes tabs the ways the popup offers
// (middle click, Ctrl/Cmd+Delete, the trash button, a window's close button),
// reads the Undo notice, takes the close back (the Undo button, Ctrl/Cmd+Z)
// and compares the windows the browser reports with the ones from before:
// the same tabs in the same order, pinned and active as they were, a closed
// window back where it was.
//
// Three modes, one browser each:
//   address   the build as it is, the permission question already asked
//             once: tabs come back by address (tabs.create)
//   sessions  a copy with "sessions" among the required permissions (a
//             headless browser cannot answer the permission question): tabs
//             come back through sessions.restore, with their history
//   ask       the build as it is, first Undo ever: the popup asks for the
//             permission and opens the addresses at once (no waiting for
//             the answer); the question is not asked twice
// Exits 1 on any failure, 2 without build/chrome. See README.md.
//
// It never connects to a running Chrome and never starts a visible browser.

import {createServer} from 'node:http'
import {existsSync, readdirSync, readFileSync, writeFileSync, cpSync, mkdtempSync, rmSync} from 'node:fs'
import {tmpdir, homedir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {launchBrowser} from '../chrome-launch.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const extDir = join(root, 'build', 'chrome')
const argv = process.argv.slice(2)
let only = 'address,sessions,ask'
for (let i = 0; i < argv.length; i++) {
	if (argv[i] === '--only') only = argv[++i]
	else { console.error('usage: node tools/close-undo-check/check.mjs [--only address,sessions,ask]'); process.exit(2) }
}
if (!existsSync(join(extDir, 'manifest.json'))) {
	console.error('no build/chrome: run `node build.mjs` first')
	process.exit(2)
}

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

const puppeteer = (await import('puppeteer-core')).default
const server = createServer((req, res) => {
	const name = decodeURIComponent(new URL(req.url, 'http://x').pathname.replace(/^\/p\//, ''))
	res.writeHead(200, {'content-type': 'text/html; charset=utf-8'})
	res.end('<!doctype html><title>' + name + '</title><body>' + name)
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const origin = 'http://127.0.0.1:' + server.address().port
const pageUrl = (name) => origin + '/p/' + encodeURIComponent(name)
const nameOf = (url) => decodeURIComponent(String(url || '').replace(origin + '/p/', ''))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
let failures = 0, oks = 0
const started = Date.now()
function report(ok, name, detail) {
	if (ok) oks++
	else failures++
	console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !detail ? '' : '\n       ' + detail))
}

async function runMode(mode) {
	console.log('\n== ' + mode + ' ==')
	const profile = mkdtempSync(join(tmpdir(), 'tmp-close-undo-check-'))
	const extCopy = mkdtempSync(join(tmpdir(), 'tmp-close-undo-check-ext-'))
	cpSync(extDir, extCopy, {recursive: true})
	const manifest = JSON.parse(readFileSync(join(extCopy, 'manifest.json'), 'utf8'))
	manifest.permissions = (manifest.permissions || []).filter((x) => x !== 'system.display')
	if (mode === 'sessions') {
		manifest.permissions.push('sessions')
		delete manifest.optional_permissions
	}
	writeFileSync(join(extCopy, 'manifest.json'), JSON.stringify(manifest, null, '\t'))
	const browser = await launchBrowser(puppeteer, {
		headless: true, executablePath: chromePath(), userDataDir: profile, enableExtensions: true, pipe: true,
		defaultViewport: null, args: ['--window-size=1000,800', '--force-color-profile=srgb', '--no-first-run', '--no-default-browser-check'],
	})
	try {
		const extId = await browser.installExtension(extCopy)
		const extOrigin = 'chrome-extension://' + extId
		// what the worker logs as an error, shown when a check fails
		const workerErrors = []
		const worker = await (await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith(extOrigin), {timeout: 8000})).worker()
		worker.on('console', (m) => { if (m.type() === 'error') workerErrors.push(m.text()) })
		const ctl = await browser.newPage()
		await ctl.goto(extOrigin + '/LICENSE.md')
		const api = (fn, ...args) => ctl.evaluate(fn, ...args)
		const own = await api(async () => (await chrome.tabs.getCurrent()).windowId)
		if (mode === 'address') await api(() => chrome.storage.local.set({closeUndoAsked: true}))
		const names = (p, n) => Array.from({length: n}, (_, i) => p + String(i + 1).padStart(2, '0'))

		// the windows other than the harness's own, as the browser reports them
		const state = async () => (await api(async (own) => (await chrome.windows.getAll({populate: true})).filter((w) => w.id !== own).map((w) => ({
			id: w.id, left: w.left, top: w.top, width: w.width, height: w.height, state: w.state,
			tabs: w.tabs.map((t) => ({id: t.id, url: t.url || t.pendingUrl, pinned: t.pinned, active: t.active, status: t.status})),
		})), own)).map((w) => ({...w, tabs: w.tabs.map((t) => ({...t, name: nameOf(t.url)}))}))
		const shape = (ws) => ws.map((w) => w.tabs.map((t) => t.name + (t.pinned ? '^' : '') + (t.active ? '*' : '')).join(' ')).sort().join(' | ')
		const settled = async () => {
			for (let i = 0; i < 100; i++) {
				if ((await state()).every((w) => w.tabs.every((t) => t.status === 'complete'))) return
				await sleep(50)
			}
		}
		// two windows of pages: A01..A06 (A03 active, A01 pinned when asked), B01..B03
		async function fresh(options = {}) {
			await api(async (own, a, b) => {
				for (const w of await chrome.windows.getAll()) if (w.id !== own) await chrome.windows.remove(w.id)
				await chrome.windows.create({url: a, focused: false, left: 40, top: 60, width: 900, height: 700})
				await chrome.windows.create({url: b, focused: false, left: 160, top: 120, width: 800, height: 600})
			}, own, names('A', 6).map(pageUrl), names('B', 3).map(pageUrl))
			await settled()
			let ws = await state()
			const a = ws.find((w) => w.tabs.length === 6)
			await api(async (id, pin) => {
				await chrome.tabs.update(id, {active: true})
				if (pin !== undefined) await chrome.tabs.update(pin, {pinned: true})
			}, a.tabs[2].id, options.pin ? a.tabs[0].id : undefined)
			await sleep(150)
			ws = await state()
			return {a: ws.find((w) => w.tabs.length === 6), b: ws.find((w) => w.tabs.length === 3), all: ws}
		}
		async function openPopup(windowId = own) {
			// opened in the harness's own window: a plain newPage lands in the
			// last focused window, which in Edge is one of the test windows
			const host = extOrigin + '/LICENSE.md?popup-host=' + Date.now()
			const made = browser.waitForTarget((t) => t.url() === host, {timeout: 8000})
			await api(async (windowId, url) => { await chrome.tabs.create({windowId, url, active: true}) }, windowId, host)
			const p = await (await made).page()
			await p.setViewport({width: 1000, height: 900})
			await p.evaluateOnNewDocument(() => { window.close = () => { window.__closed = true } })
			await p.goto(extOrigin + '/popup.html?popup')
			await p.waitForSelector('.window .tab', {timeout: 8000})
			await sleep(400)
			return p
		}
		const tabSel = (w, name) => '#tab-' + w.tabs.find((t) => t.name === name).id
		const middle = async (p, w, name) => { await p.click(tabSel(w, name), {button: 'middle'}); await sleep(120) }
		const pick = async (p, w, list) => {
			await p.keyboard.down(mod)
			for (const name of list) await p.click(tabSel(w, name))
			await p.keyboard.up(mod)
			await sleep(150)
		}
		const closeKey = async (p) => { await p.keyboard.down(mod); await p.keyboard.press('Delete'); await p.keyboard.up(mod) }
		const undoKey = async (p) => { await p.keyboard.down(mod); await p.keyboard.press('z'); await p.keyboard.up(mod) }
		const undoButton = (p) => p.click('.notice.undo .notice-undo')
		const notices = (p) => p.evaluate(() => [...document.querySelectorAll('.notice.undo .notice-text')].map((e) => e.textContent))
		const waitFor = async (fn, ms) => {
			const until = Date.now() + ms
			let got
			do {
				got = await fn()
				if (got) return got
				await sleep(100)
			} while (Date.now() < until)
			return got
		}

		// One check: `act` closes something in the popup; the notice has to say
		// `text` and the windows have to look like `closed`; then `undo`, and
		// the windows have to look as they did before.
		async function check(name, {setup, act, text, closed, undo, wait = 6000, after}) {
			const ctx = await fresh(setup)
			const before = shape(ctx.all)
			const p = await openPopup()
			try {
				await act(p, ctx)
				const said = await waitFor(async () => { const n = await notices(p); return n.length ? n : null }, 3000)
				const gone = await waitFor(async () => shape(await state()) === closed, 4000)
				report(!!said && said.length === 1 && said[0] === text && !!gone, mode + ': ' + name + ': closes, one Undo notice "' + text + '"',
					'notices ' + JSON.stringify(said) + ', windows ' + shape(await state()) + ', wanted ' + closed)
				const t0 = Date.now()
				await undo(p)
				const back = await waitFor(async () => shape(await state()) === before, wait)
				report(!!back, mode + ': ' + name + ': Undo brings everything back as it was (' + (Date.now() - t0) + ' ms)',
					'windows ' + shape(await state()) + ', wanted ' + before + '; red notices ' + JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('.notice.error .notice-text')].map((e) => e.textContent))) + '; worker errors ' + JSON.stringify(workerErrors.splice(0)))
				const left = await notices(p)
				report(left.length === 0, mode + ': ' + name + ': the notice is gone after Undo', JSON.stringify(left))
				if (after) await after(p, ctx)
			} catch (e) {
				report(false, mode + ': ' + name, String(e && e.stack || e))
			} finally {
				await p.close().catch(() => {})
			}
		}

		if (mode === 'ask') {
			// first Undo ever: the permission is asked for, and that Undo opens
			// the address at once (it does not wait for the answer)
			let asked = 0
			await check('first Undo asks for the permission', {
				act: (p, c) => middle(p, c.a, 'A05'),
				text: 'Closed 1 tab', closed: 'A01 A02 A03* A04 A06 | B01* B02 B03',
				undo: async (p) => {
					await p.evaluate(() => { window.__asked = 0; const o = chrome.permissions.request; chrome.permissions.request = function (...a) { window.__asked++; return o.apply(chrome.permissions, a) } })
					await undoButton(p)
					asked = await p.evaluate(() => window.__asked)
				},
			})
			report(asked === 1, 'ask: the Undo asked the browser for "sessions" once', 'asked ' + asked)
			report((await api(async () => (await chrome.storage.local.get('closeUndoAsked')).closeUndoAsked)) === true, 'ask: that the question was asked is stored')
			const granted = await api(() => chrome.permissions.contains({permissions: ['sessions']}))
			console.log('     (the headless browser answered: ' + (granted ? 'granted' : 'not granted') + ')')
			let again = 0
			await check('second Undo does not ask again', {
				act: (p, c) => middle(p, c.a, 'A05'),
				text: 'Closed 1 tab', closed: 'A01 A02 A03* A04 A06 | B01* B02 B03',
				undo: async (p) => {
					await p.evaluate(() => { window.__asked = 0; const o = chrome.permissions.request; chrome.permissions.request = function (...a) { window.__asked++; return o.apply(chrome.permissions, a) } })
					await undoKey(p)
					again = await p.evaluate(() => window.__asked)
				},
			})
			report(again === 0, 'ask: no second question', 'asked ' + again)
			// granted just now, the worker still the same: the list is used
			report(granted, 'ask: the permission was given (the next check needs it)')
			if (granted) {
				const back = await api(async (first, second) => {
					const settle = async (id) => { for (let i = 0; i < 100 && (await chrome.tabs.get(id)).status !== 'complete'; i++) await new Promise((r) => setTimeout(r, 50)) }
					const tab = await chrome.tabs.create({url: first, active: false})
					await settle(tab.id)
					await chrome.tabs.update(tab.id, {url: second})
					await new Promise((r) => setTimeout(r, 300))
					await settle(tab.id)
					const closed = await chrome.runtime.sendMessage({command: 'close_tabs', tab_ids: [tab.id]})
					const listed = async () => (await chrome.sessions.getRecentlyClosed()).filter((e) => e.tab && e.tab.url === second).length
					const before = await listed()
					await chrome.runtime.sendMessage({command: 'undo_close', close_id: closed.id})
					return before + ' then ' + await listed()
				}, pageUrl('H1'), pageUrl('H2'))
				report(back === '1 then 0', 'ask: once granted, an Undo takes the tab out of the browser\'s list (its history comes with it)', 'in the list: ' + back)
			}
			return
		}

		await check('middle click on a tab, Undo button', {
			act: (p, c) => middle(p, c.a, 'A05'),
			text: 'Closed 1 tab', closed: 'A01 A02 A03* A04 A06 | B01* B02 B03', undo: undoButton,
		})
		await check('middle click on the active tab, Ctrl+Z: it is the active tab again', {
			act: (p, c) => middle(p, c.a, 'A03'),
			text: 'Closed 1 tab', closed: 'A01 A02 A04* A05 A06' + ' | B01* B02 B03', undo: undoKey,
		})
		await check('three selected tabs, Ctrl+Delete, Ctrl+Z', {
			act: async (p, c) => { await pick(p, c.a, ['A02', 'A04', 'A05']); await closeKey(p) },
			text: 'Closed 3 tabs', closed: 'A01 A03* A06 | B01* B02 B03', undo: undoKey,
		})
		await check('selected tabs in two windows, the trash button, Undo button', {
			act: async (p, c) => { await pick(p, c.a, ['A01', 'A06']); await pick(p, c.b, ['B02']); await p.click('.icon.windowaction.trash') },
			text: 'Closed 3 tabs', closed: 'A02 A03* A04 A05 | B01* B03', undo: undoButton,
		})
		await check('a pinned tab comes back pinned, at the front', {
			setup: {pin: true},
			act: (p, c) => middle(p, c.a, 'A01'),
			text: 'Closed 1 tab', closed: 'A02 A03* A04 A05 A06 | B01* B02 B03', undo: undoButton,
		})
		// Two closes one after the other: a notice each, Ctrl+Z takes back the
		// last one only, a second Ctrl+Z the one before
		{
			const ctx = await fresh()
			const before = shape(ctx.all)
			const p = await openPopup()
			try {
				await middle(p, ctx.a, 'A02')
				await sleep(500)
				await middle(p, ctx.a, 'A05')
				const said = await waitFor(async () => { const n = await notices(p); return n.length === 2 ? n : null }, 3000)
				const gone = await waitFor(async () => shape(await state()) === 'A01 A03* A04 A06 | B01* B02 B03', 4000)
				report(!!said && said.every((t) => t === 'Closed 1 tab') && !!gone, mode + ': two middle clicks one after the other: two Undo notices', 'notices ' + JSON.stringify(await notices(p)) + ', windows ' + shape(await state()))
				await undoKey(p)
				const last = await waitFor(async () => shape(await state()) === 'A01 A03* A04 A05 A06 | B01* B02 B03', 6000)
				report(!!last && (await notices(p)).length === 1, mode + ': two closes: Ctrl+Z brings back the last one only', 'windows ' + shape(await state()) + ', notices ' + JSON.stringify(await notices(p)))
				await undoKey(p)
				const both = await waitFor(async () => shape(await state()) === before, 6000)
				report(!!both && (await notices(p)).length === 0, mode + ': two closes: a second Ctrl+Z the one before', 'windows ' + shape(await state()) + ', wanted ' + before + '; worker errors ' + JSON.stringify(workerErrors.splice(0)))
			} catch (e) {
				report(false, mode + ': two closes one after the other', String(e && e.stack || e))
			} finally {
				await p.close().catch(() => {})
			}
		}
		// Each close its own Undo, taken back in any order: the tabs at their
		// old places, one window
		async function twoCloses(name, first, second, undoOrder, wantClosed) {
			const ctx = await fresh()
			const before = shape(ctx.all)
			const p = await openPopup()
			try {
				await first(p, ctx)
				await waitFor(async () => (await notices(p)).length === 1, 3000)
				await second(p, ctx)
				const two = await waitFor(async () => (await notices(p)).length === 2 && shape(await state()) === wantClosed, 4000)
				report(!!two, mode + ': ' + name + ': two Undo notices', 'notices ' + JSON.stringify(await notices(p)) + ', windows ' + shape(await state()) + ', wanted ' + wantClosed)
				for (const which of undoOrder) {
					const n = (await notices(p)).length
					await p.evaluate((i) => document.querySelectorAll('.notice.undo .notice-undo')[i].click(), which === 'older' ? 0 : n - 1)
					await waitFor(async () => (await notices(p)).length === n - 1, 4000)
					await sleep(300)
				}
				const back = await waitFor(async () => shape(await state()) === before, 6000)
				report(!!back, mode + ': ' + name + ': both Undos (' + undoOrder.join(', ') + ' first): everything as it was', 'windows ' + shape(await state()) + ', wanted ' + before + '; worker errors ' + JSON.stringify(workerErrors.splice(0)))
			} catch (e) {
				report(false, mode + ': ' + name, String(e && e.stack || e))
			} finally {
				await p.close().catch(() => {})
			}
		}
		await twoCloses('A02 closed, then A04, the older Undo first',
			(p, c) => middle(p, c.a, 'A02'), (p, c) => middle(p, c.a, 'A04'), ['older', 'newer'], 'A01 A03* A05 A06 | B01* B02 B03')
		await twoCloses("B02 closed, then its window, the older Undo first",
			(p, c) => middle(p, c.b, 'B02'),
			async (p, c) => { await p.hover('#window-' + c.b.id); await p.click('#window-' + c.b.id + ' .icon.tabaction.close') },
			['older', 'newer'], 'A01 A02 A03* A04 A05 A06')
		await twoCloses("B02 closed, then its window, the newer Undo first",
			(p, c) => middle(p, c.b, 'B02'),
			async (p, c) => { await p.hover('#window-' + c.b.id); await p.click('#window-' + c.b.id + ' .icon.tabaction.close') },
			['newer', 'older'], 'A01 A02 A03* A04 A05 A06')

		let place = null
		await check("a window's close button, Undo button: the window is back where it was", {
			act: async (p, c) => {
				place = [c.b.left, c.b.top, c.b.width, c.b.height]
				await p.hover('#window-' + c.b.id)
				await p.click('#window-' + c.b.id + ' .icon.tabaction.close')
			},
			text: 'Closed a window with 3 tabs', closed: 'A01 A02 A03* A04 A05 A06', undo: undoButton,
			after: async () => {
				const b = (await state()).find((w) => w.tabs.length === 3)
				const now = b && [b.left, b.top, b.width, b.height]
				report(JSON.stringify(now) === JSON.stringify(place), mode + ': the window has its old place and size', JSON.stringify(now) + ', wanted ' + JSON.stringify(place))
			},
		})
		await check('every tab of a window selected, Ctrl+Delete: the window closes and comes back', {
			act: async (p, c) => { await pick(p, c.b, ['B01', 'B02', 'B03']); await closeKey(p) },
			text: 'Closed a window with 3 tabs', closed: 'A01 A02 A03* A04 A05 A06', undo: undoKey,
		})
		await check('a whole window and a tab of another one', {
			act: async (p, c) => { await pick(p, c.b, ['B01', 'B02', 'B03']); await pick(p, c.a, ['A04']); await closeKey(p) },
			text: 'Closed 4 tabs', closed: 'A01 A02 A03* A05 A06', undo: undoButton,
		})

		// The page's own window closes (the toolbar popup's, or a Tab Manager
		// Plus tab's): the page goes with it, and the next page that opens
		// within the 8 seconds offers the Undo.
		{
			const ctx = await fresh()
			const inB = await openPopup(ctx.b.id)
			const p2 = []
			try {
				await inB.hover('#window-' + ctx.b.id)
				await inB.click('#window-' + ctx.b.id + ' .icon.tabaction.close')
				const gone = await waitFor(async () => !(await state()).some((w) => w.id === ctx.b.id), 4000)
				// a moment, as a person needs to open the popup again (the record is
				// written once the close is done)
				await sleep(500)
				const p = await openPopup()
				p2.push(p)
				const said = await waitFor(async () => { const n = await notices(p); return n.length ? n : null }, 3000)
				report(!!gone && !!said && said.length === 1 && said[0] === 'Closed a window with 4 tabs', mode + ": the page's own window closes: the next page offers the Undo",
					'gone ' + !!gone + ', notices ' + JSON.stringify(said) + ', kept ' + JSON.stringify(await api(async () => (await chrome.storage.session.get('closeUndoRecords')).closeUndoRecords)).slice(0, 300) + ', worker errors ' + JSON.stringify(workerErrors.splice(0)))
				await undoButton(p)
				const names = (w) => w.tabs.map((t) => t.name).filter((n) => /^B0\d$/.test(n)).join(' ')
				const back = await waitFor(async () => (await state()).some((w) => names(w) === 'B01 B02 B03'), 6000)
				report(!!back, mode + ": the page's own window closes: Undo brings the window back", 'windows ' + shape(await state()))
				const p3 = await openPopup()
				p2.push(p3)
				await sleep(300)
				report((await notices(p3)).length === 0, mode + ": the page's own window closes: the kept Undo is offered once", JSON.stringify(await notices(p3)))
			} catch (e) {
				report(false, mode + ": the page's own window closes", String(e && e.stack || e))
			} finally {
				await inB.close().catch(() => {})
				for (const p of p2) await p.close().catch(() => {})
			}
		}

		// the history: a tab that went from one page to the next
		{
			const ctx = await fresh()
			await api((id, url) => chrome.tabs.update(id, {url}), ctx.a.tabs[4].id, pageUrl('A05b'))
			await sleep(300)
			await settled()
			const p = await openPopup()
			try {
				const a = (await state()).find((w) => w.tabs.length === 6)
				const before = shape(await state())
				await middle(p, a, 'A05b')
				await waitFor(async () => (await notices(p)).length === 1, 3000)
				// what the browser's list says about the closed tab (shown when the check fails)
				const listed = mode === 'sessions' ? await api(async () => (await chrome.sessions.getRecentlyClosed({maxResults: 3}))
					.map((e) => e.tab ? {url: e.tab.url, windowId: e.tab.windowId, index: e.tab.index} : {window: (e.window.tabs || []).length})) : []
				await undoButton(p)
				const back = await waitFor(async () => shape(await state()) === before, 6000)
				await settled()
				let length = 0
				for (const page of await browser.pages()) if (page.url() === pageUrl('A05b')) length = await page.evaluate(() => history.length)
				report(!!back && (mode === 'sessions' ? length >= 2 : length >= 1), mode + ': a tab with a history comes back' + (mode === 'sessions' ? ' with its history' : ' (by address: without its history)'),
					'history.length ' + length + ', windows ' + shape(await state()) + '; window ' + a.id + ', list ' + JSON.stringify(listed))
				console.log('     (history.length of the tab that came back: ' + length + ')')
			} catch (e) {
				report(false, mode + ': history', String(e && e.stack || e))
			} finally {
				await p.close().catch(() => {})
			}
		}

		// Two pages close their own windows at the same moment: the next page
		// offers both Undos (the worker keeps the list, neither overwrites
		// the other's)
		{
			const ctx = await fresh()
			const inA = await openPopup(ctx.a.id)
			const inB = await openPopup(ctx.b.id)
			const extra = []
			try {
				const shut = async (pg, w) => { await pg.hover('#window-' + w.id); await pg.click('#window-' + w.id + ' .icon.tabaction.close') }
				await Promise.all([shut(inA, ctx.a), shut(inB, ctx.b)])
				await waitFor(async () => (await state()).length === 0, 4000)
				await sleep(500)
				const p = await openPopup()
				extra.push(p)
				const said = await waitFor(async () => { const n = await notices(p); return n.length === 2 ? n : null }, 3000)
				report(!!said, mode + ': two pages close their own windows at once: the next page offers both Undos', JSON.stringify(await notices(p)))
				// both taken back (they would stay for 30 s otherwise)
				await undoKey(p)
				await sleep(300)
				await undoKey(p)
				const back = await waitFor(async () => (await state()).length === 2, 6000)
				report(!!back, mode + ': two pages close their own windows at once: both come back', 'windows ' + shape(await state()))
			} catch (e) {
				report(false, mode + ': two pages close their own windows at once', String(e && e.stack || e))
			} finally {
				for (const pg of [inA, inB, ...extra]) await pg.close().catch(() => {})
			}
		}

		// Three tabs at the same address, each with its own history (A01, A03
		// and A05 went on to the same page), closed together: through the list each
		// comes back with its own (the tabs close from the right, so the list
		// holds each at its place)
		if (mode === 'sessions') {
			// awake: only a tab that has loaded can go back (tools/asleep-check has the rest)
			await api(() => chrome.storage.local.set({restoreAsleep: false}))
			const ctx = await fresh()
			const p = await openPopup()
			try {
				for (const i of [0, 2, 4]) await api((id, url) => chrome.tabs.update(id, {url}), ctx.a.tabs[i].id, pageUrl('Dup'))
				await sleep(300)
				await settled()
				// the list catches up with the new titles before the clicks
				await sleep(700)
				const a = (await state()).find((w) => w.tabs.length === 6)
				const before = shape(await state())
				await p.keyboard.down(mod)
				for (const t of a.tabs.filter((t) => t.name === 'Dup')) await p.click('#tab-' + t.id)
				await p.keyboard.up(mod)
				await sleep(150)
				await closeKey(p)
				await waitFor(async () => (await notices(p)).length === 1, 3000)
				await undoButton(p)
				const back = await waitFor(async () => shape(await state()) === before, 6000)
				await settled()
				const now = (await state()).find((w) => w.tabs.length === 6)
				for (const t of now.tabs.filter((t) => t.name === 'Dup')) await api((id) => chrome.tabs.goBack(id), t.id).catch(() => {})
				await sleep(500)
				await settled()
				const after = shape(await state())
				report(!!back && after.startsWith('A01 A02 A03* A04 A05 A06'), mode + ': the same address three times, closed together: each comes back with its own history',
					'back ' + !!back + ', after going back ' + after)
			} catch (e) {
				report(false, mode + ': the same address twice', String(e && e.stack || e))
			} finally {
				await api(() => chrome.storage.local.remove('restoreAsleep'))
				await p.close().catch(() => {})
			}
		}

		// the notice runs out: the close stands, Ctrl+Z does nothing
		{
			const ctx = await fresh()
			const p = await openPopup()
			try {
				await middle(p, ctx.a, 'A05')
				const up = await waitFor(async () => (await notices(p)).length === 1, 3000)
				// the pointer rests on the tab list, not on the notice (that would hold its countdown)
				await p.mouse.move(5, 5)
				const out = await waitFor(async () => (await notices(p)).length === 0, 11000)
				await undoKey(p)
				await sleep(800)
				report(!!up && !!out && shape(await state()) === 'A01 A02 A03* A04 A06 | B01* B02 B03', mode + ': after 8 s the notice is gone and Ctrl+Z brings nothing back', 'windows ' + shape(await state()))
			} catch (e) {
				report(false, mode + ': timeout', String(e && e.stack || e))
			} finally {
				await p.close().catch(() => {})
			}
		}
	} finally {
		await browser.close().catch(() => {})
		rmSync(profile, {recursive: true, force: true}); rmSync(extCopy, {recursive: true, force: true})
	}
}

try {
	for (const mode of only.split(',')) await runMode(mode)
} finally {
	server.close()
}
console.log('\n' + oks + ' ok, ' + failures + ' failed, ' + Math.round((Date.now() - started) / 1000) + ' s')
process.exit(failures ? 1 : 0)
