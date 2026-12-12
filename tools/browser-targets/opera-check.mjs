// node tools/browser-targets/opera-check.mjs [--layouts <a,b>] [--only <substring>]
// click-check and drag-check on Opera (Chromium: loads build/chrome). open-check is left out: the
// toolbar popup closes itself in headless Opera (see opera.md). `--layouts` goes to click-check (all
// layouts take about 10 min in Opera), `--only` to drag-check, whose whole run is flaky in Opera (run subsets). Needs build/chrome (npm run build) and Opera: CHROME_PATH
// wins, else the usual install places, else the portable copy opera.md describes
// (<tmp-work>/browsers/opera/opera.exe next to the repo's parent). Throwaway profiles, headless.
// Exit 1 on any failure.
import {existsSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {dirname, join, resolve} from 'node:path'
import {homedir} from 'node:os'

const here = dirname(fileURLToPath(import.meta.url))
const local = process.env.LOCALAPPDATA || ''
const opera = [process.env.CHROME_PATH,
	join(local, 'Programs/Opera/opera.exe'),
	join(local, 'Programs/Opera GX/opera.exe'),
	resolve(here, '../../../browsers/opera/opera.exe'),
	join(homedir(), 'tmp-work/browsers/opera/opera.exe'),
	'/usr/bin/opera',
	'/Applications/Opera.app/Contents/MacOS/Opera'].filter(Boolean).find((p) => existsSync(p))
if (!opera) { console.error('no Opera found; set CHROME_PATH to opera.exe (portable copy: see tools/browser-targets/opera.md)'); process.exit(2) }
const argv = process.argv.slice(2)
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv.slice(i, i + 2) : [] }
let failed = 0
for (const [c, args] of [['click-check', opt('--layouts')], ['drag-check', opt('--only')]]) {
	console.log('== ' + c + ' on ' + opera)
	const r = spawnSync(process.execPath, [join(here, '..', c, 'check.mjs'), ...args], {stdio: 'inherit', env: {...process.env, CHROME_PATH: opera}})
	if (r.status !== 0) { failed++; console.error(c + ' failed (' + r.status + ')') }
}
process.exit(failed ? 1 : 0)
