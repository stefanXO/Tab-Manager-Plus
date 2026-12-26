// Probe: the group options menu ("⋯" on a tab group's label) in Firefox's REAL toolbar popup panel.
//   node tools/firefox-check/panel-probe.mjs [--headless] [--scales 1,1.25] [--unpinned] [--autohide]
// Check G07 guards that the menu stays open there; this is for finding out why something closes. It opens the
// panel, logs every resize / scroll / focus / press the page gets around the click on ⋯, and which event was
// being handled when GroupMenu closed. The same in a tab (control), and in a small ?popup window with a
// synthetic resize (the mechanism). Needs build/firefox; own throwaway profiles under out/. Changes nothing.
//   --scales     display scales to run, one Firefox each (layout.css.devPixelsPerPx)
//   --unpinned   leave the add-on's button in the extensions panel (default: pinned to the toolbar)
//   --autohide   let Firefox close the panel on a focus change, as it does for a user (default: kept open)
// Exit code: 0 the panel was probed, 1 a panel could not be opened or its menu did not open, 2 no build.
import {mkdirSync, rmSync, writeFileSync, existsSync} from 'node:fs'
import {join} from 'node:path'
import {Harness, Page, Panel, root, OUT, EXT, sleep} from './lib.mjs'

const argv = process.argv.slice(2)
const has = (n) => argv.includes(n)
const val = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d }
const headless = has('--headless')
const scales = val('--scales', '1,1.25').split(',')
const buildDir = join(root, 'build', 'firefox')
if (!existsSync(join(buildDir, 'manifest.json'))) { console.error('no build/firefox: run node build.mjs --firefox'); process.exit(2) }
mkdirSync(OUT, {recursive: true})
// a headless screen is 1366x768 unless told otherwise: too short for a 600px panel under the toolbar
process.env.MOZ_HEADLESS_WIDTH ||= '1920'
process.env.MOZ_HEADLESS_HEIGHT ||= '1200'

const HEAD = ':is(.tab-group-label, .tab-group-header):not(.static)'
const MORE = HEAD + ' > .group-more'
const CASES = [
	{name: 'list 800x600 (the defaults)', layout: 'vertical', tabWidth: 800, tabHeight: 600},
	{name: 'blocks 800x600', layout: 'blocks', tabWidth: 800, tabHeight: 600},
	{name: 'blocks 450x300', layout: 'blocks', tabWidth: 450, tabHeight: 300},
]

// ---- code run in the page: async bodies over P (the popup page's own window) and A
const INSTALL = `
	const d = P.document
	const s = {log: [], moves: 0, trustedMoves: 0, mutations: 0, resizes: 0, w: P.innerWidth, h: P.innerHeight}
	P.__probe = s
	const add = (what, info) => { s.log.push({t: P.performance.timeOrigin + P.performance.now(), what, info: info || ''}) }
	const name = (t) => { if (!t) return 'none'; if (t.nodeType === 9) return '#document'; if (t.nodeType !== 1) return 'window'; return t.tagName.toLowerCase() + (t.id ? '#' + t.id : '') + (typeof t.className === 'string' && t.className ? '.' + t.className.trim().split(/\\s+/).join('.') : '') }
	P.addEventListener('resize', (e) => {
		s.resizes++
		const same = s.w === P.innerWidth && s.h === P.innerHeight
		add('resize', 'trusted=' + e.isTrusted + ' target=' + name(e.target) + ' ' + s.w + 'x' + s.h + ' -> ' + P.innerWidth + 'x' + P.innerHeight + (same ? ' (SAME SIZE)' : ''))
		s.w = P.innerWidth; s.h = P.innerHeight
	}, true)
	d.addEventListener('scroll', (e) => { const t = e.target.nodeType === 9 ? d.scrollingElement : e.target; add('scroll', 'trusted=' + e.isTrusted + ' target=' + name(e.target) + ' scrollTop=' + (t ? t.scrollTop : '?')) }, true)
	for (const type of ['focusin', 'mousedown', 'mouseup', 'click']) d.addEventListener(type, (e) => add(type, 'trusted=' + e.isTrusted + ' target=' + name(e.target)), true)
	d.addEventListener('mousemove', (e) => { s.moves++; if (e.isTrusted) s.trustedMoves++ }, true)
	for (const type of ['blur', 'focus']) P.addEventListener(type, (e) => { if (name(e.target) === 'window') add('window ' + type) }, true)
	P.addEventListener('pagehide', () => add('pagehide'), true)
	// GroupMenu's listeners hold its own away / outside; both end in this.close(), looked up at the call: wrapped
	// here, in the microtask after React mounted it, before any later event
	const watchClose = (el) => {
		const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'))
		let f = key ? el[key] : null
		while (f && !(f.stateNode && typeof f.stateNode.away === 'function' && typeof f.stateNode.close === 'function')) f = f.return
		if (!f) return add('probe', 'GroupMenu instance not found: no close cause')
		const menu = f.stateNode, close = menu.close
		menu.close = function (save, refocus) {
			const e = P.event
			const stack = String(new Error().stack || '').split('\\n').slice(1, 6).map((l) => l.replace(/@.*\\/(?=[^/]*$)/, '@')).join(' < ')
			if (!menu.closed) { s.closedBy = e ? e.type : 'no event (unmount)'; add('GroupMenu.close', 'save=' + save + ' refocus=' + refocus + ' while handling: ' + (e ? e.type + ' trusted=' + e.isTrusted + ' target=' + name(e.target) : 'no event') + '; stack: ' + stack) }
			return close(save, refocus)
		}
	}
	new P.MutationObserver((records) => {
		for (const r of records) {
			for (const n of r.addedNodes) if (n.nodeType === 1 && n.classList.contains('group-menu')) {
				const b = n.getBoundingClientRect()
				s.opened = (s.opened || 0) + 1
				add('.group-menu ADDED', 'at ' + Math.round(b.left) + ',' + Math.round(b.top) + ' ' + Math.round(b.width) + 'x' + Math.round(b.height) + ', focus on ' + name(d.activeElement))
				try { watchClose(d.querySelector('.group-menu')) } catch (e) { add('probe', 'close not watched: ' + e) }
				if (A.poke) P.setTimeout(() => { add('probe', 'dispatches a synthetic resize'); P.dispatchEvent(new P.Event('resize')) }, 50)
			}
			for (const n of r.removedNodes) if (n.nodeType === 1 && n.classList.contains('group-menu')) add('.group-menu REMOVED')
		}
	}).observe(d.body, {childList: true})
	// what Firefox's own panel code observes to measure the page again
	new P.MutationObserver((r) => { s.mutations += r.length }).observe(d.documentElement, {attributes: true, characterData: true, childList: true, subtree: true})
	return true`
const MARK = `P.__probe.log.push({t: P.performance.timeOrigin + P.performance.now(), what: '--', info: A}); return true`
const STATE = `
	const d = P.document, s = P.__probe || {}, list = d.querySelector('.window-container')
	return {url: P.location.search, inner: P.innerWidth + 'x' + P.innerHeight, dpr: P.devicePixelRatio, body: d.body.style.width + ' x ' + d.body.style.height + ' min ' + d.body.style.minHeight,
		page: d.documentElement.scrollWidth + 'x' + d.documentElement.scrollHeight, list: list ? 'scrollTop ' + list.scrollTop + ' of ' + (list.scrollHeight - list.clientHeight) : 'none',
		menus: d.querySelectorAll('.group-menu').length, heads: d.querySelectorAll('.tab-group-header').length + ' list headers, ' + d.querySelectorAll('.tab-group-label').length + ' tile labels',
		resizes: s.resizes, mutations: s.mutations, moves: s.moves, trustedMoves: s.trustedMoves, opened: s.opened || 0, closedBy: s.closedBy || null}`
const POINT = `
	const el = P.document.querySelector(A.sel)
	if (!el) return null
	if (A.scroll) el.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: 'instant'})
	const b = el.getBoundingClientRect()
	return {x: b.left + b.width * A.fx, y: b.top + b.height / 2, w: b.width, h: b.height, shown: P.getComputedStyle(el).display !== 'none'}`

const lines = []
const say = (...a) => { const l = a.join(' '); lines.push(l); console.log(l) }
const short = (e) => String(e && e.message || e).slice(0, 600)

// one pass over an open popup page; `drv`: {run(body, arg), move(x, y), click(x, y)}
async function probe(label, drv, {poke = false, chromeLog} = {}) {
	const result = {label}
	await drv.run(INSTALL, {poke})
	const mark = (text) => drv.run(MARK, text)
	const state = () => drv.run(STATE)
	result.before = await state()
	// does a DOM change that alters no size at all bring a resize event?
	const changes = {}
	const during = async (what, body) => {
		const a = await state()
		await mark(what)
		await drv.run(body)
		await sleep(600)
		changes[what] = (await state()).resizes - a.resizes
	}
	await during('idle', 'return 1')
	await during('an attribute set on body', `P.document.body.setAttribute('data-probe', '1'); return 1`)
	await during('an empty fixed element added to body', `const e = P.document.createElement('div'); e.id = 'probe-fixed'; e.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;pointer-events:none'; P.document.body.append(e); return 1`)
	await during('that element removed', `P.document.getElementById('probe-fixed').remove(); return 1`)
	result.resizesPerChange = changes

	await mark('hover the label')
	const head = await drv.run(POINT, {sel: HEAD, fx: 0.25, scroll: true})
	if (!head) throw new Error('no tab group label in the popup')
	const inputs = []
	try { await drv.move(head.x, head.y) } catch (e) { inputs.push('real move: ' + short(e)) }
	await sleep(500)
	let more = await drv.run(POINT, {sel: MORE, fx: 0.5})
	const moved = (await state()).trustedMoves > 0
	result.hover = moved ? 'real mouse move, ⋯ ' + (more.shown ? 'shown' : 'NOT shown') : 'the page got no real mouse move'
	await mark('click ⋯')
	const t0 = Date.now()
	const pressed = () => drv.run(`return P.__probe.log.some((l) => l.what === 'mousedown' || l.what === 'click')`)
	if (moved && more.shown) try { await drv.click(more.x, more.y) } catch (e) { inputs.push('real click: ' + short(e)) }
	await sleep(150)
	if (await pressed()) result.click = 'real'
	else {
		result.click = 'synthetic DOM events' + (inputs.length ? ' (' + inputs.join('; ') + ')' : '')
		await drv.run(`const el = P.document.querySelector(A); for (const t of ['mouseover', 'mousemove', 'mousedown', 'mouseup', 'click']) el.dispatchEvent(new P.MouseEvent(t, {bubbles: true, cancelable: true, view: P, button: 0, detail: 1})); return 1`, MORE)
	}
	await sleep(1500)
	result.after = await state()
	result.opened = result.after.opened > 0
	result.stillOpen = result.after.menus > 0
	// still there: is it usable? the pointer on an entry, then a changed name
	if (result.stillOpen && !poke) {
		await mark('the menu is still open: pointer on an entry')
		const item = await drv.run(POINT, {sel: '.group-menu-item', fx: 0.5})
		if (item) try { await drv.move(item.x, item.y) } catch (e) { inputs.push('move to an entry: ' + short(e)) }
		await sleep(800)
		result.openAfterHover = (await state()).menus > 0
		await mark('escape')
		await drv.run(`const i = P.document.querySelector('.group-name-input'); if (i) i.dispatchEvent(new P.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); return 1`)
		await sleep(200)
	}
	result.closedBy = result.after.closedBy
	const log = await drv.run('return P.__probe.log')
	if (chromeLog) try { log.push(...await chromeLog()) } catch (e) { inputs.push('panel log: ' + short(e)) }
	log.sort((a, b) => a.t - b.t)
	result.log = log.map((l) => ({ms: Math.round((l.t - t0) * 10) / 10, what: l.what, info: l.info}))
	result.problems = inputs
	print(result)
	return result
}

function print(r) {
	say('\n--- ' + r.label)
	say('before:  ' + JSON.stringify(r.before))
	say('after:   ' + JSON.stringify(r.after))
	say('resize events per change: ' + JSON.stringify(r.resizesPerChange))
	say('hover:   ' + r.hover + '; click: ' + r.click + (r.problems.length ? '; problems: ' + r.problems.join('; ') : ''))
	say('log (ms from the click step):')
	for (const l of r.log) say('  ' + String(l.ms).padStart(8) + '  ' + l.what + (l.info ? '  ' + l.info : ''))
	say('RESULT ' + r.label + ': ' + (!r.opened ? 'the menu never opened' : r.stillOpen ? 'the menu is STILL OPEN after 1.5 s' + (r.openAfterHover === false ? ', but CLOSED with the pointer on an entry' : '') : 'the menu CLOSED, by: ' + (r.closedBy || 'unknown')))
}

// ---- the real panel (lib.mjs Panel)
// the browser's side: the panel's size and Firefox's own "resized" event on its <browser>
const watchPanel = (h) => h.chrome(`
	const b = document.querySelector('.webextension-popup-browser')
	if (!b) return 'no .webextension-popup-browser in the window'
	const log = window.__panelLog = []
	const size = () => { const r = b.getBoundingClientRect(); return r.width + 'x' + r.height + ' at ' + r.left + ',' + r.top }
	b.addEventListener('WebExtPopupResized', (e) => log.push({t: Date.now(), what: '[panel] WebExtPopupResized', info: 'detail=' + JSON.stringify(e.detail ?? null) + ' browser ' + size()}))
	const panel = b.closest('panel')
	panel?.addEventListener('popuphidden', (e) => { if (e.target === panel) log.push({t: Date.now(), what: '[panel] popuphidden', info: ''}) })
	return 'panel #' + (panel ? panel.id : '?') + ', <browser> ' + size() + ', remote=' + b.isRemoteBrowser + ', window ' + window.innerWidth + 'x' + window.innerHeight`)

// ---- popup.html in a window of its own
async function inWindow(h, label, url, opts, poke) {
	const {windowId, handle} = await h.newWindow(url, opts)
	const p = new Page(h, handle, windowId)
	const run = (body, arg) => p.api('const P = window.wrappedJSObject;' + body, arg)
	const act = async (x, y, more = []) => {
		await p.focus()
		await h.m.actions([{type: 'pointer', id: 'mouse', parameters: {pointerType: 'mouse'}, actions: [{type: 'pointerMove', x: Math.round(x), y: Math.round(y), duration: 0, origin: 'viewport'}, ...more]}])
	}
	try {
		await p.waitFor(`document.querySelector('${MORE}') ? true : false`, 15000)
		await sleep(1500)
		return await probe(label, {run, move: (x, y) => act(x, y), click: (x, y) => act(x, y, [{type: 'pointerDown', button: 0}, {type: 'pointerUp', button: 0}])}, {poke})
	} finally {
		await p.close()
		await sleep(300)
	}
}

const all = []
let panelsFailed = 0
for (const scale of scales) {
	const profile = join(OUT, 'profile-panel-' + scale)
	rmSync(profile, {recursive: true, force: true})
	const prefs = Number(scale) !== 1 ? {'layout.css.devPixelsPerPx': scale} : {}
	const h = new Harness({profile, extPath: buildDir, headless})
	const attempt = async (label, fn) => {
		try { const r = await fn(); if (r) all.push({scale, ...r}); return r } catch (e) { say('\n--- ' + label + '\nFAILED: ' + short(e)); all.push({scale, label, failed: short(e)}) }
	}
	try {
		await h.start({prefs})
		say('\n===== Firefox ' + h.version + ' on ' + h.platform + ', scale ' + scale + (headless ? ', headless' : ''))
		await h.openControl()
		await h.chrome(`window.resizeTo(1500, 1000); return 1`)
		// a group of two tabs, and enough tabs under it that the list scrolls
		await h.api(`
			const w = (await B.tabs.getCurrent()).windowId
			const ids = []
			for (let i = 0; i < 24; i++) ids.push((await B.tabs.create({windowId: w, active: false, url: A + 'Tab' + i})).id)
			if (!B.tabs.group || !B.tabGroups) throw new Error('this browser has no tab groups')
			const g = await B.tabs.group({tabIds: ids.slice(0, 2), createProperties: {windowId: w}})
			await B.tabGroups.update(g, {title: 'Work', color: 'red'})`, h.origin + '/p/')
		await sleep(1500)

		for (const c of CASES) {
			const settings = {layout: c.layout, tabWidth: c.tabWidth, tabHeight: c.tabHeight, animations: true}
			await h.api(`await B.storage.local.clear(); await B.storage.local.set(A)`, settings)
			await sleep(300)
			await attempt('PANEL ' + c.name, async () => {
				const panel = new Panel(h)
				try { await panel.open({ready: MORE, pin: !has('--unpinned'), autohide: has('--autohide')}) } catch (e) { panelsFailed++; throw e }
				try {
					// past the first layout, the scroll to the active tab and the opening animation
					await sleep(2000)
					say('\npanel opened by ' + panel.how + (panel.errors.length ? ' after: ' + panel.errors.join(' | ') : '') + '; button: ' + panel.button)
					say(await watchPanel(h))
					const r = await probe('PANEL ' + c.name, {run: (body, arg) => panel.api(body, arg), move: (x, y) => panel.move(x, y), click: (x, y) => panel.clickAt(x, y)}, {chromeLog: () => h.chrome('return window.__panelLog || []')})
					if (!r.opened) panelsFailed++
					say('panel after: ' + await h.chrome(`const b = document.querySelector('.webextension-popup-browser'); if (!b) return 'gone'; const r = b.getBoundingClientRect(); return r.width + 'x' + r.height`))
					return r
				} finally { await panel.close() }
			})
			await attempt('TAB ' + c.name, () => inWindow(h, 'TAB ' + c.name + ' (control)', EXT + '/popup.html', {left: 0, top: 0, width: 1000, height: 830}, false))
		}
		// the mechanism without a panel: the popup's own page and size, one resize event after the menu opened
		await attempt('?popup window', () => inWindow(h, '?popup in a small window', EXT + '/popup.html?popup', {left: 0, top: 0, width: 480, height: 640}, false))
		await attempt('?popup window + resize', () => inWindow(h, '?popup in a small window + synthetic resize 50 ms after the menu opened', EXT + '/popup.html?popup', {left: 0, top: 0, width: 480, height: 640}, true))
	} catch (e) {
		panelsFailed++
		say('scale ' + scale + ' FAILED: ' + short(e))
	} finally {
		await h.stop()
		await sleep(1000)
	}
}

say('\n===== summary')
for (const r of all) say('scale ' + r.scale + '  ' + r.label + ': ' + (r.failed ? 'FAILED (see above)' : !r.opened ? 'never opened' : r.stillOpen ? 'open' + (r.openAfterHover === false ? ', closed on hover' : '') : 'closed by ' + (r.closedBy || 'unknown')) + (r.resizesPerChange ? '; resizes per change ' + Object.values(r.resizesPerChange).join('/') : ''))
writeFileSync(join(OUT, 'panel-probe.json'), JSON.stringify(all, null, 1))
writeFileSync(join(OUT, 'panel-probe.txt'), lines.join('\n') + '\n')
process.exit(panelsFailed ? 1 : 0)
