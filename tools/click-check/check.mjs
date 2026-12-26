// click-check: real clicks on the window cards, next to the tabs (#152).
//
// node tools/click-check/check.mjs [--layouts blocks,vertical]
//
// Starts its own headless Chrome (as tools/drag-check does: Chrome for Testing
// from ~/.cache/puppeteer, or CHROME_PATH) with a fresh profile, installs
// build/chrome, opens two windows and seeds two saved windows, and opens the
// popup as popup.html?popup at 800x600. In every layout, normal and compact,
// it measures the spots of an open and a saved window card that are not a
// tab, the name or an icon (the gaps between tiles and between action icons,
// the padding, the title line next to the name, the free area after the last
// tile, the actions line) and clicks each with the browser's own mouse input:
// plain, with Shift held, and with two tabs selected. What the click does is
// read from the page: window.close() (stubbed, the popup would be gone), the
// message to the worker (focus_on_window, create_window_with_session_tabs),
// windows opened, the selection.
//
// Wanted (src/popup/cardClick.ts): with Shift or a selection no spot does
// anything and the selection stays; a plain click acts only more than
// TILE_MARGIN (10) px from every tile and outside the row of action icons.
// The Restore icon of a saved window still restores with tabs selected.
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
let layoutsArg = 'blocks,blocks-big,horizontal,vertical'
for (let i = 0; i < argv.length; i++) {
	if (argv[i] === '--layouts') layoutsArg = argv[++i]
	else { console.error('usage: node tools/click-check/check.mjs [--layouts <a,b>]'); process.exit(2) }
}
if (!existsSync(join(extDir, 'manifest.json'))) {
	console.error('no build/chrome: run `node build.mjs` first')
	process.exit(2)
}
const MARGIN = 10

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
const profile = mkdtempSync(join(tmpdir(), 'tmp-click-check-'))
const extCopy = mkdtempSync(join(tmpdir(), 'tmp-click-check-ext-'))
cpSync(extDir, extCopy, {recursive: true})
const manifest = JSON.parse(readFileSync(join(extCopy, 'manifest.json'), 'utf8'))
manifest.permissions = (manifest.permissions || []).filter((x) => x !== 'system.display')
writeFileSync(join(extCopy, 'manifest.json'), JSON.stringify(manifest, null, '\t'))
const browser = await launchBrowser(puppeteer, {
	headless: true, executablePath: chromePath(), userDataDir: profile, enableExtensions: true, pipe: true,
	defaultViewport: null, args: ['--window-size=1200,1500', '--force-color-profile=srgb', '--no-first-run', '--no-default-browser-check'],
})
const LAYOUTS = layoutsArg.split(',')
const VARIANTS = ['plain', 'shift', 'selected']
let failures = 0, oks = 0
const started = Date.now()
try {
	const extId = await browser.installExtension(extCopy)
	const extOrigin = 'chrome-extension://' + extId
	const ctl = await browser.newPage()
	await ctl.goto(extOrigin + '/LICENSE.md')
	const api = (fn, ...args) => ctl.evaluate(fn, ...args)
	const names = (p, n) => Array.from({length: n}, (_, i) => p + String(i + 1).padStart(2, '0'))
	const windows = await api(async (urls) => {
		const me = await chrome.tabs.getCurrent()
		for (const w of await chrome.windows.getAll()) if (w.id !== me.windowId) await chrome.windows.remove(w.id)
		const out = []
		for (const list of urls) out.push((await chrome.windows.create({url: list, focused: false, width: 900, height: 700})).id)
		return out
	}, [names('A', 14).map(pageUrl), names('B', 3).map(pageUrl)])
	const keep = await api(async () => (await chrome.windows.getAll()).map((w) => w.id))
	const now = Date.now()
	const tab = (index, title) => ({id: 9000 + index, index, windowId: 900, title, url: pageUrl(title), active: index === 0,
		pinned: false, audible: false, discarded: false, highlighted: index === 0, incognito: false, status: 'complete'})
	const saved = (id, name, titles, order) => ({id, name, color: 'color4', customName: true, incognito: false, date: now - 864e5,
		sessionStartTime: now - 864e5, order, tabs: titles.map((t, i) => tab(i, t)),
		windowsInfo: {id: 900, focused: false, incognito: false, type: 'normal', state: 'normal', left: 0, top: 0, width: 900, height: 700}})
	const sessions = {s1: saved('s1', 'Reading', names('S', 14), 0), s2: saved('s2', 'Taxes', names('T', 3), 1)}
	await api(async () => {
		for (let i = 0; i < 200; i++) {
			if ((await chrome.tabs.query({})).every((t) => t.status === 'complete')) return
			await new Promise((r) => setTimeout(r, 50))
		}
	})
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
	const cards = {open: '#window-' + windows[0], saved: '#session-s1'}

	// the spots of a card, measured in the page
	function spots(sel) {
		const card = document.querySelector(sel)
		if (!card) return null
		card.scrollIntoView({block: 'center'})
		const c = card.getBoundingClientRect()
		const tiles = [...card.querySelectorAll('.tab')].filter((t) => t.offsetParent !== null).map((t) => t.getBoundingClientRect())
		const out = []
		const add = (name, x, y, size) => {
			const el = document.elementFromPoint(x, y)
			const hit = el ? (el.closest('.tab') ? 'TAB ' : '') + el.tagName.toLowerCase() + '.' + String(el.className).trim().split(/\s+/).slice(0, 2).join('.') : 'none'
			let dist = Infinity
			for (const t of tiles) dist = Math.min(dist, Math.max(Math.max(t.left - x, 0, x - t.right), Math.max(t.top - y, 0, y - t.bottom)))
			out.push({name, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, size: Math.round(size * 10) / 10, hit, dist: Math.round(dist * 10) / 10,
				onTab: !!el && !!el.closest('.tab'), onName: !!el && !!el.closest('.windowName'), onIcon: !!el && !!el.closest('.icon'), onActions: !!el && !!el.closest('.window-actions'), inCard: !!el && card.contains(el)})
		}
		const none = (name, size) => out.push({name, size: Math.round(size * 10) / 10, skip: true})
		let h = null, v = null
		for (let i = 0; i + 1 < tiles.length && !h; i++) if (Math.abs(tiles[i].top - tiles[i + 1].top) < 2) h = [tiles[i], tiles[i + 1]]
		for (let i = 0; i < tiles.length && !v; i++) for (let j = i + 1; j < tiles.length; j++) if (tiles[j].top > tiles[i].bottom - 2 && Math.abs(tiles[j].left - tiles[i].left) < 2) { v = [tiles[i], tiles[j]]; break }
		if (h) { const g = h[1].left - h[0].right; g >= 1 ? add('gap between tiles (side by side)', h[0].right + g / 2, h[0].top + h[0].height / 2, g) : none('gap between tiles (side by side)', g) } else none('gap between tiles (side by side)', -1)
		if (v) { const g = v[1].top - v[0].bottom; g >= 1 ? add('gap between tiles (above/below)', v[0].left + v[0].width / 2, v[0].bottom + g / 2, g) : none('gap between tiles (above/below)', g) } else none('gap between tiles (above/below)', -1)
		const t0 = tiles[0], last = tiles[tiles.length - 1]
		const padL = t0.left - c.left
		padL >= 2 ? add('card padding left of a tile', c.left + padL / 2, t0.top + t0.height / 2, padL) : none('card padding left of a tile', padL)
		const top = Math.min(...[...card.querySelectorAll('.windowTitle, .tab, .window-actions')].map((e) => e.getBoundingClientRect().top))
		const padT = top - c.top
		padT >= 2 ? add('card padding top', c.left + c.width / 2, c.top + padT / 2, padT) : none('card padding top', padT)
		const lowest = Math.max(...[...card.querySelectorAll('.windowTitle, .tab, .window-actions')].map((e) => e.getBoundingClientRect().bottom))
		const padB = c.bottom - lowest
		padB >= 2 ? add('card padding bottom', c.left + c.width / 3, c.bottom - padB / 2, padB) : none('card padding bottom', padB)
		const h3 = card.querySelector('.windowTitle'), name = card.querySelector('.windowTitle .windowName, .windowTitle span')
		if (h3) {
			const hr = h3.getBoundingClientRect()
			if (name) {
				const nr = name.getBoundingClientRect()
				add('title: the name itself', nr.left + nr.width / 2, nr.top + nr.height / 2, nr.width)
				const side = nr.left - hr.left
				side >= 4 ? add('title line beside the name', hr.left + side / 2, hr.top + hr.height / 2, side) : none('title line beside the name', side)
			} else add('title', hr.left + hr.width / 2, hr.top + hr.height / 2, hr.width)
		} else none('title', -1)
		// free area after the last tile, on its line
		let free = c.right - last.right
		const acts = card.querySelector('.window-actions')
		const ar = acts ? acts.getBoundingClientRect() : null
		if (ar && ar.top < last.bottom && ar.bottom > last.top && ar.left > last.right) free = ar.left - last.right
		free >= 6 ? add('free area after the last tile', last.right + free / 2, last.top + last.height / 2, free) : none('free area after the last tile', free)
		if (ar) {
			const icons = [...acts.querySelectorAll('.icon')].map((e) => e.getBoundingClientRect())
			if (icons.length > 1) { const g = icons[1].left - icons[0].right; g >= 1 ? add('gap between two action icons', icons[0].right + g / 2, icons[0].top + icons[0].height / 2, g) : none('gap between two action icons', g) }
			const leftFree = ar.left - c.left
			if (!(ar.top < last.bottom && ar.bottom > last.top)) leftFree >= 6 ? add('actions line, left of the icons', ar.left - Math.min(20, leftFree / 2), ar.top + ar.height / 2, leftFree) : none('actions line, left of the icons', leftFree)
		}
		return out
	}

	const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
	async function openPopup(sel) {
		const p = await browser.newPage()
		await p.setViewport({width: 800, height: 600})
		await p.evaluateOnNewDocument(() => {
			window.__closed = false; window.__cmds = []
			// what a card's own click sends to the worker (the popup sends other things on its own, worker_version)
			const CARD_COMMANDS = ['focus_on_window', 'focus_on_window_delayed', 'create_window_with_session_tabs']
			window.close = () => { window.__closed = true }
			const orig = chrome.runtime.sendMessage
			chrome.runtime.sendMessage = function (...a) { try { if (a[0] && CARD_COMMANDS.includes(a[0].command)) window.__cmds.push(a[0].command) } catch (e) {} return orig.apply(chrome.runtime, a) }
		})
		await p.goto(extOrigin + '/popup.html?popup')
		await p.waitForSelector(sel + ' .tab', {timeout: 8000})
		// on screen before anything is measured or clicked (List: the saved windows are below the fold)
		await p.evaluate((sel) => document.querySelector(sel).scrollIntoView({block: 'center'}), sel)
		await sleep(400)
		return p
	}
	async function selectTwo(p, sel) {
		const pts = await p.evaluate((sel) => [...document.querySelectorAll(sel + ' .tab')].filter((t) => t.offsetParent !== null).slice(0, 3).map((t) => { const r = t.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2} }), sel)
		await p.keyboard.down(mod)
		await p.mouse.click(pts[0].x, pts[0].y); await p.mouse.click(pts[2].x, pts[2].y)
		await p.keyboard.up(mod)
		await sleep(150)
	}
	// what the page did since `from` (a count of messages), and the windows it opened (closed again here)
	async function outcome(p, from) {
		await sleep(500)
		// a restore makes its window first and the tabs after: Opera takes seconds over it, so wait until windows and tabs stop moving
		for (let last = '', still = 0, i = 0; still < 3 && i < 40; i++) {
			const n = await api(async () => (await chrome.windows.getAll()).length + '/' + (await chrome.tabs.query({})).length)
			still = n === last ? still + 1 : 0; last = n
			await sleep(200)
		}
		const page = await p.evaluate((n) => ({closed: window.__closed, cmds: window.__cmds.slice(n), sel: document.querySelectorAll('.tab.selected').length}), from)
		const extra = await api(async (keep) => {
			const ws = (await chrome.windows.getAll()).filter((w) => !keep.includes(w.id))
			for (const w of ws) await chrome.windows.remove(w.id)
			// Opera answers windows.remove for a restored window and leaves it open: closing its tabs does close it
			await new Promise((r) => setTimeout(r, 300))
			const alive = new Set((await chrome.windows.getAll()).map((w) => w.id))
			for (const w of ws) if (alive.has(w.id)) await chrome.tabs.remove((await chrome.tabs.query({windowId: w.id})).map((t) => t.id)).catch(() => {})
			return ws.length
		}, keep)
		const acts = []
		if (page.closed) acts.push('popup closes')
		if (page.cmds.length) acts.push(page.cmds.join('+'))
		if (extra) acts.push('opens ' + extra + ' window')
		return {acted: acts.length > 0, text: acts.join(', ') || 'nothing', sel: page.sel}
	}
	const report = (ok, name, detail) => {
		if (ok) oks++; else failures++
		console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '\n       ' + detail))
	}

	for (const layout of LAYOUTS) for (const compact of [false, true]) {
		await api(async (values) => { await chrome.storage.local.clear(); await chrome.storage.local.set(values) },
			{layout, compact, animations: false, windowTitles: true, tabactions: true, sessionsFeature: true, theme: 'light',
				windowNames: {[windows[0]]: 'First', [windows[1]]: 'Second'}, sessions})
		for (const kind of ['open', 'saved']) {
			const sel = cards[kind]
			const where = layout + (compact ? ' compact' : '') + ', ' + kind + ' card'
			let acting = 0, dead = 0
			for (const variant of ['plain', 'shift', 'selected']) {
				let p = await openPopup(sel)
				if (variant === 'selected') await selectTwo(p, sel)
				const list = (await p.evaluate(spots, sel)).filter((s) => !s.skip && s.inCard && !s.onTab && !s.onName && !s.onIcon)
				for (let i = 0; i < list.length; i++) {
					// measured again: the page may be a fresh one
					const spot = (await p.evaluate(spots, sel)).filter((s) => !s.skip && s.inCard && !s.onTab && !s.onName && !s.onIcon)[i]
					if (!spot || spot.name !== list[i].name) { report(false, where + ': ' + list[i].name + ', ' + variant, 'the spot moved'); continue }
					const before = await p.evaluate(() => ({sel: document.querySelectorAll('.tab.selected').length, cmds: window.__cmds.length}))
					if (variant === 'shift') await p.keyboard.down('Shift')
					await p.mouse.move(spot.x, spot.y)
					await p.mouse.click(spot.x, spot.y)
					if (variant === 'shift') await p.keyboard.up('Shift')
					const got = await outcome(p, before.cmds)
					const wantActs = variant === 'plain' && spot.dist > MARGIN && !spot.onActions
					if (variant === 'plain') { if (wantActs) acting++; else dead++ }
					const selOk = variant !== 'selected' || (before.sel === 2 && got.sel === 2)
					report(got.acted === wantActs && selOk, where + ': ' + spot.name + ' (' + spot.dist + 'px from a tile), ' + variant + ' click: ' + (wantActs ? 'acts' : 'nothing'),
						'got ' + got.text + ', selected ' + before.sel + ' -> ' + got.sel + ', hit ' + spot.hit)
					if (got.acted) {
						await p.close().catch(() => {})
						p = await openPopup(sel)
						if (variant === 'selected') await selectTwo(p, sel)
					}
				}
				await p.close().catch(() => {})
			}
			// both halves of the rule were on screen
			report(acting > 0 && dead > 0, where + ': has spots that act (' + acting + ') and spots that do not (' + dead + ')', 'acting ' + acting + ', dead ' + dead)
		}
		// buttons are no card background: the Restore icon restores with tabs selected
		{
			const p = await openPopup(cards.saved)
			await selectTwo(p, cards.saved)
			const icon = (sel) => { const r = document.querySelector(sel + ' .icon.restore').getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return {x: r.left + r.width / 2, y: r.top + r.height / 2, hit: el ? el.className : 'none'} }
			// clear of the bottom bar, which a tall saved window's last line is under
			await p.evaluate((sel) => document.querySelector(sel + ' .icon.restore').scrollIntoView({block: 'center'}), cards.saved)
			await sleep(200)
			// the pointer goes there first: a layout may move the icons of the card under it
			let at = await p.evaluate(icon, cards.saved)
			await p.mouse.move(at.x, at.y)
			await sleep(200)
			at = await p.evaluate(icon, cards.saved)
			const before = await p.evaluate(() => window.__cmds.length)
			await p.mouse.click(at.x, at.y)
			const got = await outcome(p, before)
			report(got.text.includes('create_window_with_session_tabs'), layout + (compact ? ' compact' : '') + ': the Restore icon restores with two tabs selected', 'got ' + got.text + ', at ' + JSON.stringify(at))
			await p.close().catch(() => {})
		}
	}
} finally {
	await browser.close().catch(() => {})
	server.close()
	rmSync(profile, {recursive: true, force: true}); rmSync(extCopy, {recursive: true, force: true})
}
console.log('\n' + oks + ' ok, ' + failures + ' failed, ' + Math.round((Date.now() - started) / 1000) + ' s')
process.exit(failures ? 1 : 0)
