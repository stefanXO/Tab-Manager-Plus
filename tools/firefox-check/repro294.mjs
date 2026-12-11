// Issue #294: right click in the "own tab" view moves to the tab (reported on Waterfox).
//   FIREFOX_PATH=<browser> BROWSER_LABEL=Waterfox node tools/firefox-check/repro294.mjs [--headless] [--rounds 10]
// Opens popup.html as a normal tab, logs every mouse event the page gets, right-clicks open tabs with a real
// pointer action and reports whether the browser switched to that tab (active tab or focused window changed).
// Read-only: it does not change the extension. Own throwaway profile under out/.
import {mkdirSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {Harness, Page, root, OUT, EXT, sleep, tabSel} from './lib.mjs'

const argv = process.argv.slice(2)
const headless = argv.includes('--headless')
const rounds = Number(argv[argv.indexOf('--rounds') + 1]) || 10
mkdirSync(OUT, {recursive: true})
const profile = join(OUT, 'profile-294')
rmSync(profile, {recursive: true, force: true})
const h = new Harness({profile, extPath: join(root, 'build', 'firefox'), headless})
const out = {browser: process.env.BROWSER_LABEL || 'Firefox', rounds, runs: []}
try {
	await h.start()
	await h.openControl()
	await h.api(`await B.storage.local.clear()`)
	await h.closeOthers()
	const page = (t) => h.page(t)
	const w = await h.api(`const out = []; for (const n of ['Alpha','Bravo','Charlie','Delta']) { const wi = await B.windows.create({url: A + n, focused: false}); out.push(wi.id) } return out`, h.origin + '/p/')
	const {windowId, handle} = await h.newWindow(EXT + '/popup.html', {left: 0, top: 0, width: 1000, height: 830})
	const p = new Page(h, handle, windowId)
	await p.waitFor(`document.querySelectorAll('.window:not(.session) .tab').length >= 4`, 15000)
	await sleep(1500)
	await p.ev(`window.__ev = []; for (const t of ['mousedown','mouseup','click','auxclick','contextmenu']) document.addEventListener(t, (e) => window.__ev.push(t + ':' + e.button + (e.ctrlKey ? '+ctrl' : '')), true)`)
	const state = () => h.api(`const wins = await B.windows.getAll({populate: true}); return wins.map((x) => ({id: x.id, focused: x.focused, active: (x.tabs.find((t) => t.active) || {}).title}))`)
	for (const title of ['Alpha', 'Bravo', 'Charlie', 'Delta']) {
		for (let i = 0; i < rounds / 4 + 1; i++) {
			await p.ev(`window.__ev = []`)
			const before = await state()
			await p.rightClick(tabSel(title))
			await sleep(600)
			const after = await state()
			const ev = await p.ev(`return window.__ev`)
			const focusedBefore = before.find((x) => x.focused)?.id, focusedAfter = after.find((x) => x.focused)?.id
			out.runs.push({title, events: ev, focusMoved: focusedBefore !== focusedAfter, popupWindow: windowId, focusedAfter})
			// bring the popup window back for the next round
			await h.api(`await B.windows.update(A, {focused: true})`, windowId)
			await sleep(300)
		}
	}
	const moved = out.runs.filter((r) => r.focusMoved).length
	const clickEvents = out.runs.filter((r) => r.events.some((e) => e.startsWith('click:'))).length
	out.summary = {total: out.runs.length, focusMoved: moved, withClickEvent: clickEvents, sampleEvents: out.runs[0]?.events}
	console.log(JSON.stringify(out.summary), '\n', out.browser, h.version, h.platform)
	writeFileSync(join(OUT, 'repro294-' + out.browser.toLowerCase() + '.json'), JSON.stringify({...out, version: h.version, platform: h.platform}, null, 1))
} finally {
	await h.stop()
}
