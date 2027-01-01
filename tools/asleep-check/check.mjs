// asleep-check: tabs that come back asleep (src/helpers/asleep.ts, #337), in a
// real headless Chrome, against build/chrome: a window of 14 tabs closed and
// Undone, by address and through the browser's list, a saved window opened,
// one of 3 tabs with few open, of 5 with many, the setting off. Which tabs sleep, that their addresses and
// titles are there, that one loads when it is used, and that a tab closed
// before still comes back to its place. Prints how many pages and images were
// asked for.
//
// node build.mjs && node tools/asleep-check/check.mjs     (npm run asleep:check, ~25 s)
//
// Chrome for Testing from ~/.cache/puppeteer, or CHROME_PATH. Exits 1 on a
// failure, 2 without build/chrome.
import {createServer} from 'node:http'
import {existsSync, mkdtempSync, cpSync, readFileSync, writeFileSync, readdirSync, rmSync} from 'node:fs'
import {tmpdir, homedir} from 'node:os'
import {join, resolve, dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {launchBrowser} from '../chrome-launch.mjs'

const extDir = join(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), 'build', 'chrome')
if (!existsSync(join(extDir, 'manifest.json'))) {
	console.error('no build/chrome: run `node build.mjs` first')
	process.exit(2)
}
const puppeteer = (await import('puppeteer-core')).default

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

async function run(mode) {
	let pages = 0, imgs = 0
	const srv = createServer((q, r) => { if (q.url.endsWith('.png')) { if (q.url.includes('slow')) imgs++; return setTimeout(() => { r.writeHead(200, {'content-type': 'image/png'}); r.end() }, 1500) } if (q.url.includes('favicon')) return r.writeHead(404).end(); pages++
		setTimeout(() => { r.writeHead(200, {'content-type': 'text/html', 'cache-control': 'no-store'}); r.write('<!doctype html><head>' + ' '.repeat(2048)); setTimeout(() => r.end((/[57]$/.test(q.url) ? '<title>Loading</title><script>setTimeout(() => { document.title = "Title ' + q.url + '" }, 700)</script>' : '<title>Title ' + q.url + '</title>') + '</head><body>' + q.url + '<img src="/slow' + q.url.slice(1) + '.png">'), 150) }, 100) })
	await new Promise((k) => srv.listen(0, '127.0.0.1', k)); const o = 'http://127.0.0.1:' + srv.address().port + '/'
	const ext = mkdtempSync(join(tmpdir(), 'tmp-asleep-check-'))
	cpSync(extDir, ext, {recursive: true})
	const manifest = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'))
	manifest.permissions = manifest.permissions.filter((x) => x !== 'system.display')
	if (mode === 'sessions') { manifest.permissions.push('sessions'); delete manifest.optional_permissions }
	writeFileSync(join(ext, 'manifest.json'), JSON.stringify(manifest))
	const b = await launchBrowser(puppeteer, {headless: true, executablePath: chromePath(), enableExtensions: true, pipe: true, defaultViewport: null, args: ['--no-first-run', '--no-default-browser-check', ...(mode === 'new ids' ? ['--disable-field-trial-config'] : [])]})
	const id = await b.installExtension(ext)
	const p = await b.newPage(); await p.goto('chrome-extension://' + id + '/documentation.html'); await p.evaluate(() => chrome.storage.local.set({closeUndoAsked: true})); for (const x of await b.pages()) if (x !== p) await x.close().catch(() => {})
	let bad = 0; const ok = (c, w, d) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + mode + ': ' + w + (c ? '' : '  ' + JSON.stringify(d))) }
	const wait = (ms) => new Promise((r) => setTimeout(r, ms))
	const send = (msg) => p.evaluate((msg) => chrome.runtime.sendMessage(msg), msg)
	const rows = () => p.evaluate(async (o) => (await chrome.windows.getAll({populate: true})).map((w) => ({id: w.id, tabs: w.tabs.map((t) => ({id: t.id, n: (t.url || t.pendingUrl || '').replace(o, ''), a: t.active, d: t.discarded, p: t.pinned, title: t.title}))})).filter((w) => !w.tabs.some((t) => t.n.includes('documentation'))), o)
	const say = (w) => w.tabs.map((t) => t.n + (t.p ? '^' : '') + (t.a ? '*' : '') + (t.d ? 'z' : '')).join(' ')
	const names = (k, n) => Array.from({length: n}, (_, i) => k + i)
	const make = async (k, n) => { const w = await p.evaluate(async (u) => (await chrome.windows.create({url: u})).id, names(k, n).map((x) => o + x)); await p.evaluate(async (w) => { const t = await chrome.tabs.query({windowId: w}); await chrome.tabs.update(t[1].id, {pinned: true}); await chrome.tabs.update(t[3].id, {active: true}) }, w); await wait(2600); return w }
	const N = 14, wantRow = (k, n, z) => [1, 0, ...Array.from({length: n - 2}, (_, i) => i + 2)].map((i) => k + i + (i === 1 ? '^' : '') + (i === 3 ? '*' : '') + (z && i !== 1 && i !== 3 ? 'z' : '')).join(' ')
	const clear = () => p.evaluate(async () => { const me = (await chrome.tabs.getCurrent()).windowId; for (const w of await chrome.windows.getAll({populate: true})) if (w.id !== me) for (const t of w.tabs) await chrome.tabs.remove(t.id).catch(() => {}) })
	try {
		// Undo: one tab closed, then the window; window back, then the tab
		let w = await make('u', N); let r = (await rows())[0]
		const one = await send({command: 'close_tabs', tab_ids: [r.tabs.find((t) => t.n === 'u6').id]}); await wait(200)
		r = (await rows())[0]; const all = await send({command: 'close_tabs', tab_ids: r.tabs.map((t) => t.id)}); await wait(300); pages = imgs = 0
		let t0 = Date.now(); await send({command: 'undo_close', close_id: all.id}); const took = Date.now() - t0; await wait(4500); r = await rows()
		ok(r.length === 1 && say(r[0]) === wantRow('u', N, true).replace(' u6z', ''), 'Undo of 13 tabs: asleep but the active and pinned one', r.map(say)); ok(r[0]?.tabs.every((t) => t.title === 'Title /' + t.n), '  titles', r[0]?.tabs.map((t) => t.title)); console.log('     answered in ' + took + ' ms, pages asked for ' + pages + ', images ' + imgs)
		await send({command: 'undo_close', close_id: one.id}); await wait(1000); r = await rows()
		ok(r.length === 1 && r[0].tabs.map((t) => t.n).join(' ') === wantRow('u', N, false).replace(/[\^*]/g, ''), 'then the tab closed before: in its old place', r.map(say))
		ok(r[0].tabs.find((t) => t.n === 'u6')?.d, '  asleep, with many tabs open', r.map(say))
		// wake one
		const z = r[0].tabs.find((t) => t.n === 'u9'); await p.evaluate((i) => chrome.tabs.update(i, {active: true}), z.id); await wait(1200); const after = (await rows())[0].tabs.find((t) => t.n === 'u9'); ok(after && after.a && !after.d, 'a click wakes a tab, at its address', after)
		await clear(); await wait(300)
		// saved window
		const saved = (k, n) => ({id: 's' + k, tabs: names(k, n).map((x, i) => ({url: o + x, title: 'Title /' + x, index: i, pinned: i === 0, active: i === Math.min(3, n - 1)})), windowsInfo: {type: 'normal', state: 'normal', left: 10, top: 10, width: 700, height: 600}})
		const open = async (k, n) => { pages = imgs = 0; const t = Date.now(); await send({command: 'create_window_with_session_tabs', session: saved(k, n), screen: undefined}); const ms = Date.now() - t; await wait(2500); const x = (await rows()).filter((w) => w.tabs.some((t) => t.n.startsWith(k))); return {row: x.map(say).join(' | '), ms, titles: x[0]?.tabs.map((t) => t.title)} }
		const row = (k, n, z) => names(k, n).map((x, i) => x + (i === 0 ? '^' : '') + (i === Math.min(3, n - 1) ? '*' : '') + (z && i !== 0 && i !== Math.min(3, n - 1) ? 'z' : '')).join(' ')
		let s = await open('f', 3); ok(s.row === row('f', 3, false), 'saved window of 3, few tabs open: awake', s)
		s = await open('s', N); ok(s.row === row('s', N, true), 'saved window of 14: asleep', s); console.log('     answered in ' + s.ms + ' ms, pages asked for ' + pages + ', images ' + imgs)
		s = await open('g', 5); ok(s.row === row('g', 5, true), 'saved window of 5, many tabs open: asleep', s)
		// two pages show their title late
		await open('t', 9); let late = []
		for (let i = 0; i < 40; i++) { late = (await rows()).find((w) => w.tabs.some((t) => t.n === 't0')).tabs; if (late.every((t) => t.a || t.p || t.d)) break; await wait(150) }
		// not with new ids: puppeteer attaches to the new tab, which loads it again
		// (without a debugger none does: 2026-12-27, Chrome 159 and Edge 159)
		if (mode !== 'new ids') ok(late.every((t, i) => t.title === 'Title /t' + i && (t.d || t.a || t.p)), '  titles, also of pages that show another one first', late.map((t) => t.title + (t.d ? ' z' : '')))
		// closed while they go to sleep, all but one
		await clear(); const going = send({command: 'create_window_with_session_tabs', session: saved('c', 12)}); await wait(500)
		let c = (await rows()).find((w) => w.tabs.some((t) => t.n.startsWith('c'))); await going; await wait(150); c = (await rows()).find((w) => w.id === c.id)
		await send({command: 'close_tabs', tab_ids: c.tabs.slice(1).map((t) => t.id)}); await wait(800); c = (await rows()).filter((w) => w.id === c.id).map(say)
		ok(c.join() === 'c0^*', 'closed while they go to sleep: all closed', c)
		await p.evaluate(() => chrome.storage.local.set({restoreAsleep: false})); s = await open('n', N); ok(s.row === row('n', N, false), 'setting off: awake', s); console.log('     answered in ' + s.ms + ' ms, pages asked for ' + pages + ', images ' + imgs)
	} catch (e) { bad++; console.log('FAIL ' + mode + ': ' + e.stack) }
	await Promise.race([b.close().catch(() => {}), wait(3000)]); rmSync(ext, {recursive: true, force: true}); srv.close(); return bad
}

// Three browsers at once. 'new ids': without its built-in trial settings Chrome
// (159) gives a tab that goes to sleep a new id, as Edge does.
const failed = (await Promise.all(['address', 'sessions', 'new ids'].map(run))).reduce((n, x) => n + x, 0)
console.log(failed ? failed + ' failed' : 'all ok')
process.exit(failed ? 1 : 0)
