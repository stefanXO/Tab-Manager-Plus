// Shared harness for tools/firefox-check: Firefox launch, extension install,
// fixtures (real windows and tabs, seeded saved windows), page drivers with
// real input (Marionette key and pointer actions, OS mouse for drags).
import {createServer} from 'node:http'
import {mkdirSync, existsSync, readdirSync, readFileSync, rmSync} from 'node:fs'
import {join, resolve, dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Marionette, launchFirefox, sleep} from './marionette.mjs'
import {osDrag, allowFirefoxPid, forgetFirefoxPid} from './osmouse.mjs'

export {sleep}
export const here = dirname(fileURLToPath(import.meta.url))
export const root = resolve(here, '..', '..')
export const OUT = join(here, 'out')
export const GECKO_ID = '{45f2dc53-96cd-4c41-91f6-f4a73a8fb2b0}'
export const UUID = '0b6b5d2e-7a41-4c9e-9a53-5f1d7c2e8a10'
export const EXT = 'moz-extension://' + UUID

// WebDriver key codes
export const K = {Ctrl: '', Shift: '', Alt: '', Meta: '', Delete: '', Backspace: '', Enter: '', Escape: '',
	Left: '', Up: '', Right: '', Down: '', Space: ' ', Tab: '', Home: '', End: ''}

export function servePages() {
	const server = createServer((req, res) => {
		const url = new URL(req.url, 'http://x')
		if (url.pathname === '/drag-selftest') {
			res.writeHead(200, {'content-type': 'text/html; charset=utf-8'})
			return res.end('<!doctype html><title>dragtest</title><body style="margin:0"><div id=a draggable=true style="width:120px;height:60px;background:#f88;position:absolute;left:20px;top:20px">drag</div><div id=b style="width:200px;height:120px;background:#8f8;position:absolute;left:300px;top:100px">drop</div><script>window.log = []; for (const t of ["dragstart", "drop", "dragend"]) document.addEventListener(t, (e) => window.log.push(t + ":" + e.isTrusted), true); document.addEventListener("dragover", (e) => e.preventDefault(), true)</script>')
		}
		const name = decodeURIComponent(url.pathname.replace(/^\/p\//, ''))
		const safe = name.replace(/[<&]/g, '')
		res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'})
		res.end('<!doctype html><title>' + safe + '</title><body>' + safe)
	})
	return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({server, origin: 'http://127.0.0.1:' + server.address().port})))
}

// the body is the text of an async function over `B` (the page's browser API)
// and `A` (the argument); its result goes back as JSON
// Marionette's WebDriver:ExecuteScript awaits a returned Promise (unlike the W3C command of the same name), so the async body
// below resolves before the value comes back; every check of the 2026-10-09 full run went through this path.
const wrap = (body) => `const B = window.wrappedJSObject.browser; const A = arguments[0]; return (async () => { ${body} })().then((r) => JSON.stringify(r === undefined ? null : r))`

export class Harness {
	constructor({port = Number(process.env.FFCHECK_PORT) || 2871, headless = false, profile, extPath, log = console.log} = {}) {
		this.port = port; this.headless = headless; this.profile = profile; this.extPath = extPath; this.log = log
		this.m = new Marionette(port)
		this.pages = []
		if (headless) this.noDrags = 'headless run: no desktop window for real OS drags, every check that needs a drag is MANUAL'
	}
	async start({prefs = {}, install = true} = {}) {
		const {server, origin} = await servePages()
		this.server = server; this.origin = origin
		this.proc = await launchFirefox({profile: this.profile, port: this.port, headless: this.headless, log: join(this.profile, '..', 'firefox-stdio.log'),
			prefs: {'extensions.webextensions.uuids': JSON.stringify({[GECKO_ID]: UUID}), ...prefs}})
		allowFirefoxPid(this.proc.pid)
		await this.m.connect()
		const caps = await this.m.newSession()
		this.version = caps.capabilities?.browserVersion
		this.platform = caps.capabilities?.platformName
		if (install) await this.install(this.extPath)
		return this
	}
	async install(path) {
		await this.m.installAddon(path, true)
		await sleep(1500)
	}
	page(name) { return this.origin + '/p/' + encodeURIComponent(name) }
	async stop() {
		if (this.proc) forgetFirefoxPid(this.proc.pid)
		await this.m.quit()
		this.m.close()
		this.server?.close()
		await sleep(500)
		try { this.proc.kill() } catch {}
	}

	// A real OS drag on a tiny page: false when the drag does not complete (screen locked or asleep, the mouse touched, another window on top)
	async selfTestDrag() {
		const {windowId, handle} = await this.newWindow(this.origin + '/drag-selftest', {width: 700, height: 500, left: 0, top: 0})
		const p = new Page(this, handle, windowId)
		await sleep(800)
		try { await p.drag('#a', '#b') } catch (e) { await p.close(); if (e.manual) throw e; return {ok: false, log: ['drag refused: ' + e.message]} }
		const log = await p.ev('return window.wrappedJSObject.log ? Array.from(window.wrappedJSObject.log) : null')
		await p.close()
		return {ok: !!log && log.join() === 'dragstart:true,drop:true,dragend:true', log}
	}

	// ---- control page: an extension page (PRIVACY.md) that has the browser API
	async openControl() {
		await this.m.setContext('content')
		const hs = await this.m.handles()
		this.ctl = hs[0]
		await this.m.switchTo(this.ctl, false)
		await this.m.navigate(EXT + '/PRIVACY.md')
		await sleep(300)
	}
	// runs async `body` in the control page; result is JSON-parsed
	async api(body, arg) {
		await this.m.switchTo(this.ctl, false)
		const r = await this.m.exec(wrap(body), [arg ?? null])
		return r === null || r === undefined ? null : JSON.parse(r)
	}
	// privileged Firefox UI code (about: tabs, private windows, the sidebar)
	async chrome(body, arg) {
		await this.m.setContext('chrome')
		try { return await this.m.exec(body, [arg ?? null]) } finally { await this.m.setContext('content') }
	}

	// the handle of the first tab matching a URL prefix
	async handleFor(urlPrefix, timeout = 10000) {
		const t0 = Date.now()
		while (Date.now() - t0 < timeout) {
			for (const h of await this.m.handles()) {
				try {
					await this.m.switchTo(h, false)
					if ((await this.m.url()).startsWith(urlPrefix)) return h
				} catch {}
			}
			await sleep(200)
		}
		throw new Error('no tab for ' + urlPrefix)
	}

	// a new browser window with one tab on `url`; returns {windowId, handle}
	async newWindow(url, opts = {}) {
		const before = new Set(await this.m.handles())
		const w = await this.api(`return await B.windows.create(A)`, {url, focused: true, ...opts})
		let handle
		for (let i = 0; i < 100 && !handle; i++) {
			for (const h of await this.m.handles()) if (!before.has(h)) handle = h
			if (!handle) await sleep(100)
		}
		if (!handle) throw new Error('window did not appear: ' + url)
		return {windowId: w.id, handle}
	}

	// closes every window but the control page's
	async closeOthers() {
		await this.api(`const me = await B.tabs.getCurrent(); for (const w of await B.windows.getAll()) if (w.id !== me.windowId) await B.windows.remove(w.id)`)
		// the control page's own window was found through getCurrent
		await sleep(300)
	}

	async shot(page, name) {
		const file = join(OUT, name.replace(/[^\w.-]+/g, '_') + '.png')
		await this.m.switchTo(page.handle ?? page, true)
		await this.m.screenshot(file)
		return 'out/' + name.replace(/[^\w.-]+/g, '_') + '.png'
	}
}

// A page of the extension (or any page) driven with real input
export class Page {
	constructor(h, handle, windowId) { this.h = h; this.m = h.m; this.handle = handle; this.windowId = windowId }
	async focus() { await this.m.switchTo(this.handle, true) }
	async ev(js, ...args) {
		await this.m.switchTo(this.handle, false)
		return this.m.exec(js, args)
	}
	// async function body, result as JSON
	async evj(body, arg) {
		await this.m.switchTo(this.handle, false)
		const r = await this.m.exec(`const A = arguments[0]; return (async () => { ${body} })().then((r) => JSON.stringify(r === undefined ? null : r))`, [arg ?? null])
		return r === null || r === undefined ? null : JSON.parse(r)
	}
	// the page's own browser API, as in the control page
	async api(body, arg) {
		await this.m.switchTo(this.handle, false)
		const r = await this.m.exec(wrap(body), [arg ?? null])
		return r === null || r === undefined ? null : JSON.parse(r)
	}
	async goto(url) { await this.focus(); await this.m.navigate(url) }
	async waitFor(js, timeout = 8000, ...args) {
		const t0 = Date.now()
		let last
		while (Date.now() - t0 < timeout) {
			try { last = await this.ev('return (' + js + ')', ...args) } catch (e) { last = String(e.message) }
			if (last === true || (last && typeof last === 'object' && last !== null) || (typeof last === 'string' && last && !last.startsWith('javascript error'))) return last
			await sleep(100)
		}
		throw new Error('timeout waiting for: ' + js.slice(0, 120) + ' (last ' + JSON.stringify(last) + ')')
	}
	// centre (or fractional point) of the first match, in CSS px of the viewport
	async point(sel, fx = 0.5, fy = 0.5) {
		const r = await this.ev(`const el = document.querySelector(arguments[0]); if (!el) return null; el.scrollIntoView({block: 'nearest', inline: 'nearest'}); const b = el.getBoundingClientRect(); return {x: b.left + b.width * arguments[1], y: b.top + b.height * arguments[2], w: b.width, h: b.height}`, sel, fx, fy)
		if (!r) throw new Error('not on the page: ' + sel)
		return r
	}
	async screenOrigin() {
		return this.ev('return {x: window.mozInnerScreenX * devicePixelRatio, y: window.mozInnerScreenY * devicePixelRatio, d: devicePixelRatio}')
	}
	#ptr(actions) { return this.m.actions([{type: 'pointer', id: 'mouse', parameters: {pointerType: 'mouse'}, actions}]) }
	#keys(actions) { return this.m.actions([{type: 'key', id: 'kb', actions}]) }
	async mod(keys, fn) {
		await this.focus()
		if (keys.length) await this.#keys(keys.map((value) => ({type: 'keyDown', value})))
		try { await fn() } finally {
			if (keys.length) await this.#keys(keys.map((value) => ({type: 'keyUp', value})))
		}
	}
	async clickAt(x, y, button = 0, mods = []) {
		await this.mod(mods, async () => {
			await this.#ptr([{type: 'pointerMove', x: Math.round(x), y: Math.round(y), duration: 0, origin: 'viewport'}, {type: 'pointerDown', button}, {type: 'pointerUp', button}])
		})
		await sleep(120)
	}
	async click(sel, fx, fy) { const p = await this.point(sel, fx, fy); await this.clickAt(p.x, p.y) }
	async ctrlClick(sel) { const p = await this.point(sel); await this.clickAt(p.x, p.y, 0, [K.Ctrl]) }
	// the popup's selection gesture: right-click; Shift+right-click a range
	async rightClick(sel, mods = []) { const p = await this.point(sel); await this.clickAt(p.x, p.y, 2, mods) }
	async hover(sel, fx, fy) {
		await this.focus()
		const p = await this.point(sel, fx, fy)
		await this.#ptr([{type: 'pointerMove', x: Math.round(p.x), y: Math.round(p.y), duration: 0, origin: 'viewport'}])
		await sleep(150)
	}
	async press(...keys) { await this.focus(); for (const k of keys) await this.#keys([{type: 'keyDown', value: k}, {type: 'keyUp', value: k}]); await sleep(80) }
	async chord(modifier, key) {
		await this.focus()
		await this.#keys([{type: 'keyDown', value: modifier}, {type: 'keyDown', value: key}, {type: 'keyUp', value: key}, {type: 'keyUp', value: modifier}])
		await sleep(120)
	}
	async type(text) { await this.focus(); for (const ch of text) await this.#keys([{type: 'keyDown', value: ch}, {type: 'keyUp', value: ch}]); await sleep(150) }
	// a real OS-level drag of `from` onto `to` (selectors, or {sel, fx, fy}); `into`: another page that takes the drop
	async drag(from, to, into = this, opts = {}) {
		if (this.h.noDrags) throw Object.assign(new Error(this.h.noDrags), {manual: true})
		const f = typeof from === 'string' ? {sel: from} : from
		const t = typeof to === 'string' ? {sel: to} : to
		await this.focus()
		const a = await this.point(f.sel, f.fx ?? 0.5, f.fy ?? 0.5)
		const o = await this.screenOrigin()
		const src = {x: Math.round(o.x + a.x * o.d), y: Math.round(o.y + a.y * o.d)}
		let dst
		if (into !== this) {
			await into.focus()
			const b = await into.point(t.sel, t.fx ?? 0.5, t.fy ?? 0.5)
			const o2 = await into.screenOrigin()
			dst = {x: Math.round(o2.x + b.x * o2.d), y: Math.round(o2.y + b.y * o2.d)}
			await this.focus()
		} else {
			const b = await this.point(t.sel, t.fx ?? 0.5, t.fy ?? 0.5)
			dst = {x: Math.round(o.x + b.x * o.d), y: Math.round(o.y + b.y * o.d)}
		}
		// the page may have shifted while measuring (scrolling into view): measure the source again
		const a2 = await this.point(f.sel, f.fx ?? 0.5, f.fy ?? 0.5)
		src.x = Math.round(o.x + a2.x * o.d); src.y = Math.round(o.y + a2.y * o.d)
		osDrag(src, dst, opts)
		await sleep(400)
	}
	async shot(name) { return this.h.shot(this, name) }
	async close() { try { await this.h.api(`await B.windows.remove(A)`, this.windowId) } catch {} }
}

// ---- the real toolbar popup panel. Marionette lists no handle for it: its page is reached from the control page
// (extension.getViews), real mouse input goes through the browser window (chrome context) the panel is part of
const short = (e) => String(e && e.message || e).slice(0, 600)
const timed = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(what + ': no answer in ' + ms + ' ms')), ms) })]).finally(() => clearTimeout(t)) }
const PANEL_PREFS = ['extensions.openPopupWithoutUserGesture.enabled', 'ui.popup.disable_autohide']
const VIEW = `const P = B.extension.getViews({type: 'popup'}).filter((v) => v.location.pathname === '/popup.html').pop(); if (!P) throw new Error('no popup view');`

export class Panel {
	constructor(h) { this.h = h; this.how = null; this.errors = [] }
	// Opens it over the control page's window and waits for `ready` (a selector) in its page. Throws with
	// `manual` when Firefox showed no panel at all, a plain error when the page came without `ready`.
	// `pin`: the add-on's button on the toolbar, not in the extensions panel; `autohide`: Firefox may close the
	// panel on a focus change, as for a user
	async open({ready, pin = true, autohide = false}) {
		const {h, errors} = this
		await h.api(`const w = await B.windows.update((await B.tabs.getCurrent()).windowId, {focused: true}); return w.id`)
		this.button = await h.chrome(`
			Services.prefs.setBoolPref(arguments[0].prefs[0], true)
			Services.prefs.setBoolPref(arguments[0].prefs[1], !arguments[0].autohide)
			if (window.innerWidth < 1000 || window.innerHeight < 700) window.resizeTo(Math.max(window.outerWidth, 1100), Math.max(window.outerHeight, 740))
			const id = arguments[0].id.toLowerCase().replace(/[^a-z0-9_-]/g, '_') + '-browser-action'
			try {
				if (arguments[0].pin) window.CustomizableUI.addWidgetToArea(id, 'nav-bar')
				return id + ' in ' + JSON.stringify(window.CustomizableUI.getPlacementOfWidget(id))
			} catch (e) { return 'not placed: ' + e }`, {id: GECKO_ID, pin, autohide, prefs: PANEL_PREFS})
		await h.api(`await B.action.setPopup({popup: 'popup.html?popup=true'})`)
		let page = false
		const shown = async () => {
			let last = ''
			for (const t0 = Date.now(); Date.now() - t0 < 8000;) {
				try { if (await this.api(`return !!P.document.querySelector(A)`, ready)) return true; page = true; last = 'the popup page has no ' + ready } catch (e) { last = short(e) }
				await sleep(150)
			}
			errors.push('  then: ' + last)
			return false
		}
		const ways = {
			'action.openPopup({windowId})': () => h.api(`await B.action.openPopup({windowId: (await B.tabs.getCurrent()).windowId})`),
			'action.openPopup()': () => h.api(`await B.action.openPopup()`),
			'browserActionFor(extension).openPopup (chrome)': () => h.chrome(`return (async () => {
				const {ExtensionParent} = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs')
				await ExtensionParent.apiManager.global.browserActionFor(WebExtensionPolicy.getByID(arguments[0]).extension).openPopup(window, true)
				return 1 })()`, GECKO_ID),
		}
		for (const [name, open] of Object.entries(ways)) {
			// an open that never answers may still have shown the panel: shown() decides
			try { await timed(open(), 10000, name) } catch (e) { errors.push(name + ': ' + short(e)) }
			if (await shown()) { this.how = name; return this }
			errors.push(name + ': no usable panel')
			await this.hide()
		}
		await this.close()
		throw Object.assign(new Error((page ? 'the panel opened, its page was not ready:\n  ' : 'the panel could not be opened:\n  ') + errors.join('\n  ')), {manual: !page})
	}
	async hide() {
		try { await this.h.chrome(`for (const b of document.querySelectorAll('.webextension-popup-browser')) b.closest('panel')?.hidePopup(); return 1`) } catch {}
		await sleep(700)
	}
	async close() {
		await this.hide()
		try { await this.h.chrome(`for (const p of arguments[0]) Services.prefs.clearUserPref(p); return 1`, PANEL_PREFS) } catch {}
	}
	// async function body over `P` (the popup page's window), `B` and `A`; result as JSON
	api(body, arg) { return this.h.api(VIEW + body, arg) }

	// page point -> point in the browser window, where the panel's <browser> is
	async #at(x, y) {
		const o = await this.h.chrome(`const b = document.querySelector('.webextension-popup-browser'); if (!b) return null; const r = b.getBoundingClientRect(); return {x: r.left + b.clientLeft, y: r.top + b.clientTop}`)
		if (!o) throw new Error('the panel is gone')
		return {x: Math.round(o.x + x), y: Math.round(o.y + y)}
	}
	// Marionette's pointer actions, then Firefox's own test input (whichever this version has): the second only
	// when the first brought no real event to the page, two clicks would undo each other. Throws `manual` when
	// neither did.
	async #input(type, x, y, actions, types) {
		const p = await this.#at(x, y)
		const m = this.h.m
		await this.api(`if (!P.__input) { const n = P.__input = {mousemove: 0, mousedown: 0}; for (const t of ['mousemove', 'mousedown']) P.document.addEventListener(t, (e) => { if (e.isTrusted) n[t]++ }, true) } return 1`)
		const count = () => this.api('return P.__input[A]', type)
		const n = await count()
		let why = 'nothing reached the page'
		try {
			await m.setContext('chrome')
			try { await m.actions([{type: 'pointer', id: 'mouse', parameters: {pointerType: 'mouse'}, actions: [{type: 'pointerMove', ...p, duration: 0, origin: 'viewport'}, ...actions]}]) } finally { await m.setContext('content') }
		} catch (e) { why = short(e) }
		await sleep(150)
		if (await count() > n) return
		let why2 = 'nothing reached the page'
		try {
			await this.h.chrome(`
				for (const type of arguments[0].types) {
					const n = type === 'mousemove' ? 0 : 1
					if (typeof window.synthesizeMouseEvent === 'function') window.synthesizeMouseEvent(type, arguments[0].x, arguments[0].y, {button: 0, clickCount: n}, {})
					else window.windowUtils.sendMouseEvent(type, arguments[0].x, arguments[0].y, 0, n, 0)
				}
				return 1`, {...p, types})
		} catch (e) { why2 = short(e) }
		await sleep(150)
		if (await count() === n) throw Object.assign(new Error('no real ' + type + ' reached the panel; actions: ' + why + '; test input: ' + why2), {manual: true})
	}
	move(x, y) { return this.#input('mousemove', x, y, [], ['mousemove']) }
	clickAt(x, y) { return this.#input('mousedown', x, y, [{type: 'pointerDown', button: 0}, {type: 'pointerUp', button: 0}], ['mousemove', 'mousedown', 'mouseup']) }
	// centre (or a fraction of the width) of the first match; `scroll`: into view first
	async point(sel, fx = 0.5, scroll = false) {
		const r = await this.api(`
			const el = P.document.querySelector(A.sel)
			if (!el) return null
			if (A.scroll) el.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: 'instant'})
			const b = el.getBoundingClientRect()
			return {x: b.left + b.width * A.fx, y: b.top + b.height / 2, w: b.width}`, {sel, fx, scroll})
		if (!r) throw new Error('not in the panel: ' + sel)
		if (!r.w) throw new Error('not shown in the panel: ' + sel)
		return r
	}
	async hover(sel, fx, scroll) { const p = await this.point(sel, fx, scroll); await this.move(p.x, p.y) }
	async click(sel) { const p = await this.point(sel); await this.clickAt(p.x, p.y) }
}

// ---- fixtures
export const tabRec = (page, index, title, extra = {}) => ({id: 9000 + index, index, windowId: 900, title, url: page(title), active: index === 0,
	pinned: false, audible: false, discarded: false, highlighted: index === 0, incognito: false, status: 'complete', ...extra})
export function savedRec(page, id, name, color, age, titles, order, extra = {}) {
	const now = Date.now()
	return {id, name, color, customName: true, incognito: false, date: now - age, sessionStartTime: now - age, order,
		tabs: titles.map((t, i) => typeof t === 'string' ? tabRec(page, i, t) : t),
		windowsInfo: {id: 900, focused: false, incognito: false, type: 'normal', state: 'normal', left: 0, top: 0, width: 900, height: 700}, ...extra}
}
export const DAY = 864e5

export const tabSel = (title) => '.window:not(.session) .tab[data-hover^="' + title + '\\a "]'
export const savedSel = (title) => '.session .tab[data-hover^="' + title + '\\a "]'
