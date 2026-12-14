// node tools/browser-targets/edge-check.mjs
// The smoke checks (click-check, open-check, drag-check) and the restore check
// (restore-active.mjs, next to this file) on Microsoft Edge.
// Sets CHROME_PATH to the installed Edge unless it is set already; needs
// build/chrome (npm run build). Throwaway profiles, headless. Exit 1 on any failure.
import {existsSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {dirname, join} from 'node:path'

const edge = [process.env.CHROME_PATH,
	'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
	'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
	'/usr/bin/microsoft-edge',
	'/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'].filter(Boolean).find((p) => existsSync(p))
if (!edge) { console.error('no Edge found; set CHROME_PATH to msedge'); process.exit(2) }
const tools = join(dirname(fileURLToPath(import.meta.url)), '..')
let failed = 0
for (const c of ['click-check', 'open-check', 'drag-check']) {
	console.log('== ' + c + ' on ' + edge)
	const r = spawnSync(process.execPath, [join(tools, c, 'check.mjs')], {stdio: 'inherit', env: {...process.env, CHROME_PATH: edge}})
	if (r.status !== 0) { failed++; console.error(c + ' failed (' + r.status + ')') }
}
console.log('== restore-active on ' + edge)
const r = spawnSync(process.execPath, [join(tools, 'browser-targets', 'restore-active.mjs')], {stdio: 'inherit', env: {...process.env, CHROME_PATH: edge}})
if (r.status !== 0) { failed++; console.error('restore-active failed (' + r.status + ')') }
process.exit(failed ? 1 : 0)
