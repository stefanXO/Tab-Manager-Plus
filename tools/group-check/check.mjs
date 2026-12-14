// node tools/group-check/check.mjs [--ext <dir>] [--optional]
//
// The browser's tab groups, against the built extension (build/chrome) in a
// real Chrome or Edge: what the popup shows of them and what its buttons do
// to them, with the browser's own tabGroups API on the other side. Starts its
// own headless browser (Chrome for Testing from ~/.cache/puppeteer, or
// CHROME_PATH) on a throwaway profile; never a running browser.
//
// A headless browser cannot answer the question an optional permission asks,
// so the checks install a copy of the build with tabGroups granted up front.
// --optional installs the build as it is and checks the popup without the
// permission: no group shown, nothing broken.
//
// Exit 1 when a check fails, 2 when the build is missing.
import {existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, cpSync, rmSync} from 'node:fs'
import {createServer} from 'node:http'
import {homedir, tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const argv = process.argv.slice(2)
let extDir = join(repo, 'build', 'chrome')
let optional = false
for (let i = 0; i < argv.length; i++) {
	if (argv[i] === '--ext') extDir = resolve(argv[++i])
	else if (argv[i] === '--optional') optional = true
	else { console.error('usage: node tools/group-check/check.mjs [--ext <dir>] [--optional]'); process.exit(2) }
}
if (!existsSync(join(extDir, 'manifest.json'))) { console.error('no build at ' + extDir + ': npm run build'); process.exit(2) }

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

// real pages for the tabs: /p/<name> has the title <name>
function servePages() {
	const server = createServer((req, res) => {
		const name = decodeURIComponent(new URL(req.url, 'http://x').pathname.replace(/^\/p\//, ''))
		res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'})
		res.end('<!doctype html><title>' + name.replace(/[<&]/g, '') + '</title><body>' + name.replace(/[<&]/g, ''))
	})
	return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({server, origin: 'http://127.0.0.1:' + server.address().port})))
}

const puppeteer = (await import('puppeteer-core')).default
const {server, origin} = await servePages()
const page = (name) => origin + '/p/' + encodeURIComponent(name)
const profile = mkdtempSync(join(tmpdir(), 'tmp-group-check-'))
const browser = await puppeteer.launch({
	headless: true,
	executablePath: chromePath(),
	userDataDir: profile,
	enableExtensions: true,
	pipe: true,
	defaultViewport: null,
	args: ['--window-size=1200,1500', '--force-color-profile=srgb', '--no-first-run', '--no-default-browser-check'],
})
console.log('browser: ' + await browser.version())
let extCopy = ''
let failures = 0
let count = 0
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function check(name, ok, detail = '') {
	count++
	if (!ok) failures++
	console.log((ok ? '  ok    ' : '  FAIL  ') + name + (ok || !detail ? '' : '\n          ' + detail))
}
async function until(fn, ms = 5000) {
	const end = Date.now() + ms
	for (;;) {
		const v = await fn()
		if (v || Date.now() > end) return v
		await sleep(50)
	}
}

try {
	// The copy the checks install. system.display goes (getInfo() crashes
	// headless Chrome on Windows, see drag-check); tabGroups is granted up
	// front unless --optional asks for the build as it is.
	extCopy = mkdtempSync(join(tmpdir(), 'tmp-group-check-ext-'))
	cpSync(extDir, extCopy, {recursive: true})
	const built = JSON.parse(readFileSync(join(extDir, 'manifest.json'), 'utf8'))
	const manifest = JSON.parse(JSON.stringify(built))
	manifest.permissions = (manifest.permissions || []).filter((x) => x !== 'system.display')
	if (!optional) {
		if (!manifest.permissions.includes('tabGroups')) manifest.permissions.push('tabGroups')
		if (manifest.optional_permissions) {
			manifest.optional_permissions = manifest.optional_permissions.filter((x) => x !== 'tabGroups')
			if (!manifest.optional_permissions.length) delete manifest.optional_permissions
		}
	}
	// for the question the manifest check asks the browser (never in the real build)
	manifest.permissions.push('management')
	writeFileSync(join(extCopy, 'manifest.json'), JSON.stringify(manifest, null, '	'))
	const extId = await browser.installExtension(extCopy)
	const extOrigin = 'chrome-extension://' + extId
	const ctl = await browser.newPage()
	await ctl.goto(extOrigin + '/LICENSE.md')
	const api = (fn, ...args) => ctl.evaluate(fn, ...args)

	// ------------------------------------------------------------ the manifest
	// What an update from a build without tabGroups would ask the user: Chrome
	// disables an extension whose update adds a warning until the user accepts
	// it (decisions 2026-12-10). The built manifest must add none.
	console.log('\nthe manifest')
	{
		const without = JSON.parse(JSON.stringify(built))
		without.permissions = without.permissions.filter((x) => x !== 'tabGroups')
		delete without.optional_permissions
		// (the call was named getPermissionWarningByManifest before Chrome's rename)
		const warn = (m) => api((s) => new Promise((ok) => (chrome.management.getPermissionWarningsByManifest || chrome.management.getPermissionWarningByManifest).call(chrome.management, s, ok)), JSON.stringify(m))
		const before = await warn(without), after = await warn(built)
		const added = after.filter((w) => !before.includes(w))
		check('the built manifest adds no permission warning over one without tabGroups', added.length === 0, 'adds: ' + JSON.stringify(added))
		const required = JSON.parse(JSON.stringify(without))
		required.permissions.push('tabGroups')
		const asRequired = (await warn(required)).filter((w) => !before.includes(w))
		console.log('          (tabGroups as a required permission would add: ' + JSON.stringify(asRequired) + ')')
	}

	// The fixture: window A (four tabs), window B (three tabs, the first two in
	// the red group "Work"), the popup in a tab of the control window.
	async function fixture(settings = {}) {
		for (const t of browser.targets()) {
			if (!t.url().includes('/popup.html')) continue
			const p = await t.asPage().catch(() => null)
			await p?.close().catch(() => {})
		}
		await api(async () => {
			const me = await chrome.tabs.getCurrent()
			for (const w of await chrome.windows.getAll()) if (w.id !== me.windowId) await chrome.windows.remove(w.id)
			// and what an earlier check may have left in the control window
			for (const t of await chrome.tabs.query({windowId: me.windowId})) if (t.id !== me.id && t.url !== 'about:blank') await chrome.tabs.remove(t.id)
		})
		const made = await api(async (urls, grouped) => {
			await chrome.storage.local.clear()
			await chrome.storage.session?.clear()
			const out = []
			for (const list of urls) {
				const w = await chrome.windows.create({url: list, focused: false, width: 900, height: 700})
				out.push({id: w.id, tabs: (await chrome.tabs.query({windowId: w.id})).sort((a, b) => a.index - b.index).map((t) => t.id)})
			}
			let groupId = -1
			if (grouped && chrome.tabGroups) {
				groupId = await chrome.tabs.group({tabIds: out[1].tabs.slice(0, 2), createProperties: {windowId: out[1].id}})
				await chrome.tabGroups.update(groupId, {title: 'Work', color: 'red'})
			} else if (grouped) {
				groupId = await chrome.tabs.group({tabIds: out[1].tabs.slice(0, 2), createProperties: {windowId: out[1].id}})
			}
			return {a: out[0], b: out[1], groupId}
		}, [[page('Alpha'), page('Bravo'), page('Charlie'), page('Delta')], [page('Echo'), page('Foxtrot'), page('Golf')]], true)
		await api((values) => chrome.storage.local.set(values), {layout: 'blocks', theme: 'light', animations: false, ...settings})
		// window A has the focus, as the user's own window would
		await api((id) => chrome.windows.update(id, {focused: true}), made.a.id)
		return made
	}
	async function openPopup() {
		// in the control window, not in the window that has the focus: the
		// windows under test hold only their own tabs
		const opened = browser.waitForTarget((t) => t.url().startsWith(extOrigin + '/popup.html'), {timeout: 10000})
		await api(async (url) => { const me = await chrome.tabs.getCurrent(); await chrome.tabs.create({windowId: me.windowId, url, active: true}) }, extOrigin + '/popup.html')
		const p = await (await opened).asPage()
		await p.bringToFront()
		await p.setViewport({width: 1100, height: 1400})
		const errors = []
		p.on('pageerror', (e) => errors.push(String(e)))
		p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
		await p.waitForFunction(() => document.querySelectorAll('.window:not(.session) .tab').length >= 7, {timeout: 10000})
		p.errors = errors
		return p
	}
	// the browser's own record: every window's tabs with their group
	const state = () => api(async () => {
		const groups = chrome.tabGroups ? await chrome.tabGroups.query({}) : []
		const out = {}
		for (const w of await chrome.windows.getAll({populate: true})) {
			out[w.id] = w.tabs.map((t) => ({id: t.id, title: t.title, url: t.url || t.pendingUrl || '', groupId: t.groupId}))
		}
		return {windows: out, groups}
	})
	const groupsOfWindow = (s, windowId) => s.groups.filter((g) => g.windowId === windowId)
	const click = async (p, selector, opts = {}) => {
		const el = await p.waitForSelector(selector, {timeout: 5000})
		const box = await el.boundingBox()
		if (opts.mod) await p.keyboard.down(MOD)
		await p.mouse.click(box.x + box.width * (opts.at || 0.5), box.y + box.height / 2, {count: opts.count || 1})
		if (opts.mod) await p.keyboard.up(MOD)
	}

	if (optional) {
		// ------------------------------------------- without the permission
		console.log('\nwithout the tabGroups permission')
		const f = await fixture()
		const p = await openPopup()
		await sleep(500)
		check('the popup lists every tab', await p.$$eval('.window:not(.session) .tab', (els) => els.length) >= 7)
		check('no group label, header line or band is shown', await p.$$eval('.tab-group-label, .tab-group-header, .tab-group-cell, .tab-group-band', (els) => els.length) === 0)
		check('no tab is marked as grouped', await p.$$eval('.tab.grouped', (els) => els.length) === 0)
		check('the popup logs no error', p.errors.length === 0, p.errors.join(' | '))
		const s = await state()
		check('the browser still has the group', s.windows[f.b.id].filter((t) => t.groupId === f.groupId).length === 2)
		await p.close()
	} else {
		// ------------------------------------------------------- the popup
		console.log('\nthe popup shows the groups (Blocks)')
		{
			const f = await fixture()
			const p = await openPopup()
			const label = await p.waitForSelector('.tab-group-label', {timeout: 5000}).catch(() => null)
			check('window B has one name label', !!label && await p.$$eval('.tab-group-label', (els) => els.length) === 1)
			check('no box and no header row in the tile view', await p.$$eval('.tab-group-box, .tab-group-header', (els) => els.length) === 0)
			check('the label carries the group\'s name', await p.$eval('.tab-group-label .group-name', (el) => el.textContent).catch(() => '') === 'Work')
			check('its two tabs are marked as grouped, the others are not', await p.$$eval('.tab.grouped', (els) => els.map((e) => e.id).sort().join()) === f.b.tabs.slice(0, 2).map((id) => 'tab-' + id).sort().join())
			check('the label\'s bar is in the group\'s color (red), the label has no box', await p.$eval('.tab-group-label', (el) => { const b = getComputedStyle(el, '::before'); const s = getComputedStyle(el); return b.backgroundColor === 'rgb(217, 48, 37)' && parseFloat(b.width) > 0 && s.borderTopStyle === 'none' && s.backgroundColor === 'rgba(0, 0, 0, 0)' }).catch(() => false))
			// The card's grid (layout/view-blocks.css): equal columns, each tile
			// stretched to its column less its margins. Measured from the grid
			// itself, not from a fixed tile size: every tile of window B starts
			// on a column and is as wide as a column less its margins, as the
			// tiles of window A (no group) are; "Work" spans 2 columns (a label
			// is 1 or 2) and is as tall as a tile.
			const geo = await p.$eval('#window-' + f.b.id, (win) => {
				const grid = win.querySelector('.windowcontainer')
				const gs = getComputedStyle(grid)
				const cols = gs.gridTemplateColumns.split(' ').map(parseFloat)
				const step = cols[0]
				const origin = grid.getBoundingClientRect().left + parseFloat(gs.paddingLeft) + parseFloat(gs.borderLeftWidth)
				const label = win.querySelector('.tab-group-label').getBoundingClientRect()
				const tile = win.querySelector('.tab')
				const m = parseFloat(getComputedStyle(tile).marginLeft)
				const tiles = [...win.querySelectorAll('.tab')].map((t) => t.getBoundingClientRect())
				const onColumn = (left) => { const k = (left - m - origin) / step; return Math.abs(k - Math.round(k)) < 0.02 }
				const offGrid = tiles.filter((r) => !onColumn(r.left) || Math.abs(r.width - (step - 2 * m)) > 0.6).length
				return {cols: cols.length, step, m, w: label.width, h: label.height, labelOnColumn: onColumn(label.left), tw: tiles[0].width, th: tiles[0].height, offGrid}
			})
			const plain = await p.$eval('#window-' + f.a.id, (win) => win.querySelector('.tab').getBoundingClientRect().width)
			check('the label spans 2 grid columns, starts on one and is a tile tall', geo.labelOnColumn && Math.abs(geo.w - (2 * geo.step - 2 * geo.m)) < 0.6 && Math.abs(geo.h - geo.th) < 0.6, JSON.stringify(geo))
			check('every tile sits on a grid column, as wide as a tile of a window without groups', geo.offGrid === 0 && Math.abs(geo.tw - plain) < 0.6, JSON.stringify({...geo, plain}))
			check('the options button shows only on hover', await p.$eval('.tab-group-label .group-more', (el) => getComputedStyle(el).display) === 'none')

			// a change in the browser reaches the popup
			await api((id) => chrome.tabGroups.update(id, {title: 'Play', color: 'blue'}), f.groupId)
			check('a rename in the browser shows in the popup', !!await until(() => p.$eval('.tab-group-label .group-name', (el) => el.textContent === 'Play').catch(() => false)))

			// ------------------------------------------- collapse, shared with the browser
			console.log('\ncollapse')
			await click(p, '.tab-group-label', {at: 0.25})
			check('a click on the label collapses the browser\'s group', !!await until(async () => (await state()).groups.find((g) => g.id === f.groupId)?.collapsed === true))
			check('the group\'s tiles leave the popup', !!await until(() => p.$$eval('.tab.grouped', (els) => els.length === 0)))
			check('the label stays, marked collapsed, the count in its corner', !!await until(() => p.$eval('.tab-group-label', (el) => el.classList.contains('collapsed') && el.querySelector('.group-count')?.textContent === '2').catch(() => false)))
			// the search finds tabs of a collapsed group
			await p.click('.searchBoxInput')
			await p.keyboard.type('Foxtrot')
			check('a search shows the matching tab of the collapsed group', !!await until(() => p.$$eval('.tab.grouped', (els, id) => els.length === 1 && els[0].id === id, 'tab-' + f.b.tabs[1])))
			await p.$eval('.searchBoxInput', (el) => { el.select() })
			await p.keyboard.press('Backspace')
			// and whatever the search picked is let go
			await p.keyboard.press('Escape')
			check('and hides it again when the search ends', !!await until(() => p.$$eval('.tab.grouped', (els) => els.length === 0)))
			await api((id) => chrome.tabGroups.update(id, {collapsed: false}), f.groupId)
			check('expanding in the browser shows the tabs again', !!await until(() => p.$$eval('.tab.grouped', (els) => els.length === 2 && els.every((e) => e.getBoundingClientRect().width > 0))))
			check('and the label is no longer collapsed', !!await until(() => p.$eval('.tab-group-label', (el) => !el.classList.contains('collapsed')).catch(() => false)))
			await api((id) => chrome.tabGroups.update(id, {collapsed: true}), f.groupId)
			check('collapsing in the browser collapses it here', !!await until(() => p.$eval('.tab-group-label', (el) => el.classList.contains('collapsed')).catch(() => false)))
			await click(p, '.tab-group-label', {at: 0.25})
			check('a second click on the label expands the browser\'s group', !!await until(async () => (await state()).groups.find((g) => g.id === f.groupId)?.collapsed === false))
			check('and the tiles are back', !!await until(() => p.$$eval('.tab.grouped', (els) => els.length === 2)))

			// ----------------------------------------------------- the options menu
			console.log('\nthe options menu')
			const openMenu = async () => {
				await p.hover('.tab-group-label')
				await click(p, '.tab-group-label .group-more')
				return !!await p.waitForSelector('.group-menu', {timeout: 3000}).catch(() => null)
			}
			const menuGone = () => until(() => p.$$eval('.group-menu', (els) => els.length === 0))
			check('⋯ opens the menu', await openMenu())
			check('the name field has the focus', await p.evaluate(() => document.activeElement?.classList.contains('group-name-input')))
			check('the menu is inside the popup', await p.$eval('.group-menu', (el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }))
			check('nine swatches, the current color ringed', await p.$$eval('.group-swatch', (els) => els.length === 9 && els.filter((e) => e.classList.contains('current')).map((e) => e.dataset.color).join() === 'blue'))
			check('no "Add selected tabs" while nothing is selected', await p.$$eval('.group-menu-item[data-action="add"]', (els) => els.length) === 0)
			check('no "Close group" entry: new tab, move to a new window, ungroup', await p.$$eval('.group-menu-item', (els) => els.map((e) => e.dataset.action).join()) === 'new-tab,move-window,ungroup')
			await click(p, '.group-swatch[data-color="green"]')
			check('a swatch recolors the browser\'s group', !!await until(async () => (await state()).groups.find((g) => g.id === f.groupId)?.color === 'green'))
			check('and the menu stays open', await p.$$eval('.group-menu', (els) => els.length) === 1)
			await p.focus('.group-name-input')
			await p.keyboard.down(MOD); await p.keyboard.press('a'); await p.keyboard.up(MOD)
			await p.keyboard.type('Reading')
			check('keys typed in the menu do not reach the search box', await p.$eval('.searchBoxInput', (el) => el.value) === '')
			await p.keyboard.press('Enter')
			check('Enter renames the browser\'s group', !!await until(async () => (await state()).groups.find((g) => g.id === f.groupId)?.title === 'Reading'))
			check('and closes the menu', !!await menuGone())

			await openMenu()
			await p.keyboard.type('Nope')
			await p.keyboard.press('Escape')
			check('Escape closes the menu', !!await menuGone())
			await sleep(400)
			check('without renaming', (await state()).groups.find((g) => g.id === f.groupId)?.title === 'Reading')

			await openMenu()
			await p.keyboard.type('Away')
			await click(p, '.searchBoxInput')
			check('a click outside closes the menu', !!await menuGone())
			check('and keeps the typed name', !!await until(async () => (await state()).groups.find((g) => g.id === f.groupId)?.title === 'Away'))
			await p.$eval('.searchBoxInput', (el) => el.blur())

			// add the selected tab (the third of window B) to the group; the entry
			// shows only while a selected tab of the window is outside the group
			await click(p, '#tab-' + f.b.tabs[2], {mod: true})
			await openMenu()
			check('"Add selected tabs" shows with the count', await p.$eval('.group-menu-item[data-action="add"]', (el) => el.textContent.includes('1')).catch(() => false))
			await click(p, '.group-menu-item[data-action="add"]')
			check('it puts the selected tab in the group', !!await until(async () => (await state()).windows[f.b.id].every((t) => t.groupId === f.groupId)))
			check('and the tab stays in its window', (await state()).windows[f.b.id].length === 3 && (await state()).windows[f.a.id].length === 4)
			check('the menu closes', !!await menuGone())

			await openMenu()
			await click(p, '.group-menu-item[data-action="ungroup"]')
			check('Ungroup takes every tab out, the tabs stay open', !!await until(async () => { const s = await state(); return s.windows[f.b.id].length === 3 && s.windows[f.b.id].every((t) => t.groupId === -1) }), JSON.stringify((await state()).windows[f.b.id]))
			check('the label and the menu are gone', !!await until(() => p.$$eval('.tab-group-label, .group-menu', (els) => els.length === 0)))
			check('the popup logged no error', p.errors.length === 0, p.errors.join(' | '))
			await p.close()
		}

		// ------------------------------------------------------- the list view
		console.log('\nthe list view')
		{
			const f = await fixture({layout: 'vertical'})
			const p = await openPopup()
			const header = await p.waitForSelector('.tab-group-header', {timeout: 5000}).catch(() => null)
			check('window B has one header line', !!header && await p.$$eval('.tab-group-header', (els) => els.length) === 1)
			check('it counts the tabs', await p.$eval('.tab-group-header .group-count', (el) => el.textContent).catch(() => '') === '2 tabs')
			const align = await p.$eval('#window-' + f.b.id, (win) => {
				const head = win.querySelector('.tab-group-header')
				const chev = head.querySelector('.group-chevron').getBoundingClientRect()
				const name = head.querySelector('.group-name').getBoundingClientRect()
				const row = win.querySelector('.tab.grouped')
				const fav = row.querySelector('.iconoverlay').getBoundingClientRect()
				const title = row.querySelector('.tabtitle').getBoundingClientRect()
				return {chev: chev.left + chev.width / 2, fav: fav.left + fav.width / 2, name: name.left, title: title.left}
			})
			check('the chevron is centred on the favicons, the name starts on the titles', Math.abs(align.chev - align.fav) < 0.6 && Math.abs(align.name - align.title) < 0.6, JSON.stringify(align))
			await click(p, '.tab-group-header .group-name')
			check('a click on the header collapses the browser\'s group', !!await until(async () => (await state()).groups.find((g) => g.id === f.groupId)?.collapsed === true))
			check('only the header line is left', !!await until(() => p.$eval('#window-' + f.b.id, (win) => win.querySelectorAll('.tab.grouped').length === 0 && win.querySelector('.tab-group-header.collapsed') !== null)))
			await api((id) => chrome.tabGroups.update(id, {collapsed: false}), f.groupId)
			check('expanding in the browser brings the rows back', !!await until(() => p.$$eval('.tab.grouped', (els) => els.length === 2)))
			await p.hover('.tab-group-header')
			await click(p, '.tab-group-header .group-more')
			check('its ⋯ opens the same menu', !!await p.waitForSelector('.group-menu', {timeout: 3000}).catch(() => null))
			check('and does not collapse the group', (await state()).groups.find((g) => g.id === f.groupId)?.collapsed === false)
			check('the popup logged no error', p.errors.length === 0, p.errors.join(' | '))
			await p.close()
		}

		// ------------------------------------------------------ move a group
		// Real drags through Chrome's own drag pipeline, as tools/drag-check
		// does: the mouse pressed and moved on the source starts the html5 drag,
		// Input.setInterceptDrags hands it back here, Input.dispatchDragEvent
		// delivers the dragovers and the drop. A drop the page does not take
		// never fires, as in a real drag.
		console.log('\nmove a group')
		const pointOf = async (p, sel, fx = 0.5, fy = 0.5) => {
			const at = await p.evaluate((sel, fx, fy) => {
				const el = document.querySelector(sel)
				if (!el) return null
				el.scrollIntoView({block: 'nearest', inline: 'nearest'})
				const r = el.getBoundingClientRect()
				return {x: r.left + r.width * fx, y: r.top + r.height * fy}
			}, sel, fx, fy)
			if (!at) throw new Error('not on the page: ' + sel)
			return at
		}
		const realDrag = async (p, from, to) => {
			const cdp = await p.createCDPSession()
			try {
				await cdp.send('Input.setInterceptDrags', {enabled: true})
				const src = await pointOf(p, from.sel, from.fx ?? 0.3, from.fy ?? 0.5)
				const intercepted = new Promise((ok, fail) => {
					const timer = setTimeout(() => fail(new Error('no drag started at ' + from.sel)), 3000)
					cdp.once('Input.dragIntercepted', (e) => { clearTimeout(timer); ok(e.data) })
				})
				const mouse = (type, at, extra = {}) => cdp.send('Input.dispatchMouseEvent', {type, x: at.x, y: at.y, button: 'left', ...extra})
				await mouse('mouseMoved', src, {button: 'none'})
				await mouse('mousePressed', src, {buttons: 1, clickCount: 1})
				for (let i = 1; i <= 5; i++) await mouse('mouseMoved', {x: src.x + i * 3, y: src.y + i * 3}, {buttons: 1})
				const data = await intercepted
				const dst = await pointOf(p, to.sel, to.fx ?? 0.5, to.fy ?? 0.5)
				const dragEvent = (type, at) => cdp.send('Input.dispatchDragEvent', {type, x: at.x, y: at.y, data})
				const from0 = {x: src.x + 15, y: src.y + 15}
				await dragEvent('dragEnter', from0)
				const steps = Math.max(1, Math.round(Math.hypot(dst.x - from0.x, dst.y - from0.y) / 24))
				for (let i = 1; i <= steps; i++) {
					await dragEvent('dragOver', {x: from0.x + (dst.x - from0.x) * i / steps, y: from0.y + (dst.y - from0.y) * i / steps})
					await sleep(8)
				}
				for (let i = 0; i < 3; i++) { await dragEvent('dragOver', dst); await sleep(30) }
				await dragEvent('drop', dst)
				await mouse('mouseReleased', dst, {buttons: 0, clickCount: 1})
				return data
			} finally {
				await cdp.send('Input.setInterceptDrags', {enabled: false}).catch(() => {})
				await cdp.detach().catch(() => {})
			}
		}
		const titlesIn = (s, windowId) => (s.windows[windowId] || []).map((t) => t.url.replace(/^.*\/p\//, ''))
		const groupOf = (s, id) => s.groups.find((g) => g.id === id)
		// marks the label named Work, wherever it is now, for the selectors below
		const mark = (p) => p.evaluate(() => {
			for (const el of document.querySelectorAll('[data-check]')) el.removeAttribute('data-check')
			const el = [...document.querySelectorAll('.tab-group-label')].find((e) => e.querySelector('.group-name')?.textContent === 'Work')
			if (el) el.setAttribute('data-check', 'work')
			return !!el
		})
		const inGroup = (s, windowId, id) => (s.windows[windowId] || []).filter((t) => t.groupId === id).map((t) => t.url.replace(/^.*\/p\//, '')).join()
		{
			const f = await fixture()
			const p = await openPopup()
			await p.waitForSelector('#window-' + f.b.id + ' .tab-group-label', {timeout: 5000})
			// (a) onto Bravo, in its left half: before Bravo in window A
			const data = await realDrag(p, {sel: '#window-' + f.b.id + ' .tab-group-label'}, {sel: '#tab-' + f.a.tabs[1], fx: 0.2})
			check('the drag carries the group', JSON.stringify(data.items || data).includes('x-tab-manager-group'), JSON.stringify(data).slice(0, 300))
			let s = await until(async () => { const st = await state(); return groupOf(st, f.groupId)?.windowId === f.a.id ? st : null }) || await state()
			check('the dropped group is in window A, before Bravo', titlesIn(s, f.a.id).join() === 'Alpha,Echo,Foxtrot,Bravo,Charlie,Delta', JSON.stringify(titlesIn(s, f.a.id)))
			check('with its name, color and both tabs', groupOf(s, f.groupId)?.title === 'Work' && groupOf(s, f.groupId)?.color === 'red' && inGroup(s, f.a.id, f.groupId) === 'Echo,Foxtrot', JSON.stringify(s.groups))
			check('window B lost them', titlesIn(s, f.b.id).join() === 'Golf', JSON.stringify(titlesIn(s, f.b.id)))
			check('the popup shows the label in window A', !!await until(() => p.$('#window-' + f.a.id + ' .tab-group-label').then((el) => !!el)))
			// (b) within window A, onto Delta's right half: to the end
			await realDrag(p, {sel: '#window-' + f.a.id + ' .tab-group-label'}, {sel: '#tab-' + f.a.tabs[3], fx: 0.85})
			s = await until(async () => { const st = await state(); return titlesIn(st, f.a.id).join() === 'Alpha,Bravo,Charlie,Delta,Echo,Foxtrot' ? st : null }) || await state()
			check('dragged within its window it goes to the end', titlesIn(s, f.a.id).join() === 'Alpha,Bravo,Charlie,Delta,Echo,Foxtrot', JSON.stringify(titlesIn(s, f.a.id)))
			check('and keeps its tabs', inGroup(s, f.a.id, f.groupId) === 'Echo,Foxtrot')
			// (c) into the middle of another group: Alpha and Bravo in "Two"; a
			// drop before Bravo is in the middle of Two: Work goes after Two
			const two = await api(async (ids) => { const id = await chrome.tabs.group({tabIds: ids}); await chrome.tabGroups.update(id, {title: 'Two', color: 'blue'}); return id }, f.a.tabs.slice(0, 2))
			await until(() => p.$$eval('#window-' + f.a.id + ' .tab-group-label', (els) => els.length === 2))
			await mark(p)
			await realDrag(p, {sel: '[data-check="work"]'}, {sel: '#tab-' + f.a.tabs[1], fx: 0.2})
			s = await until(async () => { const st = await state(); return titlesIn(st, f.a.id).join() === 'Alpha,Bravo,Echo,Foxtrot,Charlie,Delta' ? st : null }) || await state()
			check('dropped into another group\'s middle it lands right after that group', titlesIn(s, f.a.id).join() === 'Alpha,Bravo,Echo,Foxtrot,Charlie,Delta', JSON.stringify(titlesIn(s, f.a.id)))
			check('both groups stay whole', inGroup(s, f.a.id, two) === 'Alpha,Bravo' && inGroup(s, f.a.id, f.groupId) === 'Echo,Foxtrot', JSON.stringify(s.windows[f.a.id]))
			// (e) the menu: a new tab at the group's end, in the group
			const openMenuOf = async (sel) => {
				await p.hover(sel)
				await click(p, sel + ' .group-more')
				return !!await p.waitForSelector('.group-menu', {timeout: 3000}).catch(() => null)
			}
			await mark(p)
			check('the menu has New tab in group and Move to new window before Ungroup', await openMenuOf('[data-check="work"]') && await p.$$eval('.group-menu-item', (els) => els.map((e) => e.dataset.action).join()) === 'new-tab,move-window,ungroup')
			await click(p, '.group-menu-item[data-action="new-tab"]')
			s = await until(async () => { const st = await state(); return (st.windows[f.a.id] || []).filter((t) => t.groupId === f.groupId).length === 3 ? st : null }) || await state()
			const tabsA = s.windows[f.a.id] || []
			const workTabs = tabsA.filter((t) => t.groupId === f.groupId)
			check('"New tab in group" adds a tab at the group\'s end', workTabs.length === 3 && tabsA.indexOf(workTabs[2]) === tabsA.indexOf(workTabs[1]) + 1 && !/\/p\//.test(workTabs[2].url), JSON.stringify(tabsA))
			// (d) Move to new window
			await until(() => p.$$eval('.group-menu', (els) => els.length === 0))
			await mark(p)
			await openMenuOf('[data-check="work"]')
			const before = Object.keys(s.windows)
			await click(p, '.group-menu-item[data-action="move-window"]')
			s = await until(async () => { const st = await state(); const w = groupOf(st, f.groupId)?.windowId; return w && !before.includes(String(w)) ? st : null }) || await state()
			const nw = groupOf(s, f.groupId)?.windowId
			check('"Move to new window" puts the group in a new window', !!nw && !before.includes(String(nw)), JSON.stringify(s.groups))
			check('with its name, color and its three tabs, and no blank tab left', groupOf(s, f.groupId)?.title === 'Work' && groupOf(s, f.groupId)?.color === 'red' && (s.windows[nw] || []).length === 3 && (s.windows[nw] || []).every((t) => t.groupId === f.groupId), JSON.stringify(s.windows[nw]))
			check('window A keeps its own tabs and Two', titlesIn(s, f.a.id).join() === 'Alpha,Bravo,Charlie,Delta' && inGroup(s, f.a.id, two) === 'Alpha,Bravo', JSON.stringify(titlesIn(s, f.a.id)))
			check('the popup logged no error', p.errors.length === 0, p.errors.join(' | '))
			await p.close()
		}
		{
			// (f) the List view: the header line dragged onto Alpha's top half
			const f = await fixture({layout: 'vertical'})
			const p = await openPopup()
			await p.waitForSelector('#window-' + f.b.id + ' .tab-group-header', {timeout: 5000})
			await realDrag(p, {sel: '#window-' + f.b.id + ' .tab-group-header .group-name', fx: 0.5}, {sel: '#tab-' + f.a.tabs[0], fy: 0.2})
			const s = await until(async () => { const st = await state(); return groupOf(st, f.groupId)?.windowId === f.a.id ? st : null }) || await state()
			check('List: the header line dragged onto Alpha puts the group first in window A', titlesIn(s, f.a.id).join() === 'Echo,Foxtrot,Alpha,Bravo,Charlie,Delta' && inGroup(s, f.a.id, f.groupId) === 'Echo,Foxtrot', JSON.stringify(titlesIn(s, f.a.id)))
			check('the popup logged no error', p.errors.length === 0, p.errors.join(' | '))
			await p.close()
		}

		// ------------------------------------------------------ Group selected
		// The popup lives in the control window; the selected tabs are in window
		// B and window A has the focus. The new group must be made in window B.
		console.log('\nGroup selected')
		{
			const f = await fixture()
			const p = await openPopup()
			await click(p, '#tab-' + f.b.tabs[2], {mod: true})
			const button = await p.waitForSelector('#window-' + f.b.id + ' .group-selected', {timeout: 3000}).catch(() => null)
			check('window B offers "Group selected"', !!button)
			if (button) await button.click()
			const done = await until(async () => { const s = await state(); return s.groups.length === 2 })
			const s = await state()
			check('a second group exists', !!done)
			check('the selected tab is still in window B', s.windows[f.b.id]?.some((t) => t.id === f.b.tabs[2]), 'windows: ' + JSON.stringify(s.windows))
			check('and its new group is in window B', groupsOfWindow(s, f.b.id).length === 2, 'groups: ' + JSON.stringify(s.groups))
			check('window A is as it was', s.windows[f.a.id]?.length === 4 && s.windows[f.a.id].every((t) => t.groupId === -1))
			await p.close()
		}

		// ------------------------------------------- a saved tab opened in a group
		// What a saved tab dropped on an open window asks the worker for: opened
		// between the two tabs of the group it joins the group, opened after the
		// last tab it stays outside.
		console.log('\na saved tab opened in an open window')
		{
			const f = await fixture()
			const open = (index, name) => api((m) => chrome.runtime.sendMessage(m), {command: 'open_saved_tabs', window_id: f.b.id, index, saved_tabs: [{url: page(name), pinned: false}]})
			check('the worker opens it', await open(1, 'Inside') === 1)
			let s = await until(async () => { const st = await state(); return st.windows[f.b.id].length === 4 ? st : null }) || await state()
			const inside = s.windows[f.b.id][1]
			check('between the group\'s two tabs', s.windows[f.b.id].length === 4 && s.windows[f.b.id][0].groupId === f.groupId && s.windows[f.b.id][2].groupId === f.groupId, JSON.stringify(s.windows[f.b.id]))
			check('and it is in the group', !!inside && inside.groupId === f.groupId, JSON.stringify(inside))
			await open(undefined, 'Outside')
			s = await until(async () => { const st = await state(); return st.windows[f.b.id].length === 5 ? st : null }) || await state()
			check('one opened at the end of the window is in no group', s.windows[f.b.id].length === 5 && s.windows[f.b.id][4].groupId === -1, JSON.stringify(s.windows[f.b.id]))
		}

		// --------------------------------------------------- save and restore
		// Window B is saved from the popup and closed; window A has the focus
		// when the saved window is restored. The group comes back in the new
		// window, and window A is left alone.
		console.log('\nsave and restore')
		{
			const f = await fixture()
			await api((id) => chrome.tabGroups.update(id, {collapsed: false}), f.groupId)
			const p = await openPopup()
			await click(p, '#window-' + f.b.id + ' .tabaction.save')
			const saved = await until(() => api(async () => {
				const all = Object.values((await chrome.storage.local.get(null))).flatMap((v) => Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : [])
				return all.find((s) => s && Array.isArray(s.tabs) && Array.isArray(s.tabGroups)) || null
			}))
			check('the saved window remembers the group', !!saved && saved.tabGroups.length === 1 && saved.tabGroups[0].title === 'Work' && saved.tabGroups[0].color === 'red', JSON.stringify(saved && saved.tabGroups))
			check('and which of its tabs were in it', !!saved && saved.tabs.filter((t) => t.groupId === saved.tabGroups[0].id).length === 2)
			check('the saved card shows its two tabs on the band with the name', !!await until(() => p.$$eval('.window.session .tab.grouped', (els) => els.length === 2)) && await p.$eval('.window.session .tab-group-label', (el) => el.textContent === 'Work' && !el.querySelector('.group-more')).catch(() => false))
			await api((id) => chrome.windows.remove(id), f.b.id)
			await api((id) => chrome.windows.update(id, {focused: true}), f.a.id)
			await sleep(300)
			let newId
			if (saved) newId = await api((session) => chrome.runtime.sendMessage({command: 'create_window_with_session_tabs', session, tab_id: null}), saved)
			const s = await until(async () => { const st = await state(); return st.groups.length ? st : null }) || await state()
			check('restoring opens a new window with the three tabs', !!newId && s.windows[newId]?.length === 3, 'window ' + newId + ': ' + JSON.stringify(s.windows[newId]))
			const g = s.groups[0]
			check('the group is back, with its name and color', s.groups.length === 1 && g.title === 'Work' && g.color === 'red', JSON.stringify(s.groups))
			check('in the restored window, not in the focused one', !!g && g.windowId === newId, 'group in window ' + (g && g.windowId) + ', restored ' + newId + ', focused ' + f.a.id)
			check('around the same two tabs', !!g && s.windows[newId]?.filter((t) => t.groupId === g.id).map((t) => t.url.replace(/^.*\/p\//, '')).join() === 'Echo,Foxtrot', JSON.stringify(s.windows[newId]))
			check('window A is as it was', s.windows[f.a.id]?.length === 4 && s.windows[f.a.id].every((t) => t.groupId === -1), JSON.stringify(s.windows[f.a.id]))
			await p.close()
		}
	}
} catch (e) {
	failures++
	console.error('\ngroup-check stopped: ' + (e && e.stack || e))
} finally {
	await browser.close().catch(() => {})
	server.close()
	for (const dir of [profile, extCopy]) if (dir) try { rmSync(dir, {recursive: true, force: true, maxRetries: 5}) } catch {}
}
console.log('\n' + (failures ? failures + ' of ' + count + ' failed' : 'all ' + count + ' passed'))
process.exit(failures ? 1 : 0)
