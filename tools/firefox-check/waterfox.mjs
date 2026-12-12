// Runs the firefox-check harness (or the #294 probe) against Waterfox.
//   npm run check:waterfox -- [run.mjs options]        e.g. -- --headless --skip-upgrade
//   npm run check:waterfox:294 -- [repro294.mjs options]
// Waterfox is found through WATERFOX_PATH, then the usual places (macOS /Applications and ~/Applications, Windows
// Program Files, Linux /usr/bin); nothing is installed or downloaded. Use a portable copy: see README.md.
import {existsSync} from 'node:fs'
import {join, dirname} from 'node:path'
import {homedir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const candidates = [
	process.env.WATERFOX_PATH,
	'/Applications/Waterfox.app/Contents/MacOS/waterfox',
	join(homedir(), 'Applications/Waterfox.app/Contents/MacOS/waterfox'),
	'C:/Program Files/Waterfox/waterfox.exe',
	'/usr/bin/waterfox',
	'/opt/waterfox/waterfox',
].filter(Boolean)
const exe = candidates.find((p) => existsSync(p))
if (!exe) {
	console.error('Waterfox not found. Set WATERFOX_PATH to the waterfox binary (a portable copy is fine), tried:\n  ' + candidates.join('\n  '))
	process.exit(2)
}
const script = process.argv[2] === '--294' ? 'repro294.mjs' : 'run.mjs'
const args = process.argv.slice(script === 'repro294.mjs' ? 3 : 2)
const r = spawnSync(process.execPath, [join(here, script), ...args], {stdio: 'inherit', env: {...process.env, FIREFOX_PATH: exe, BROWSER_LABEL: 'Waterfox'}})
process.exit(r.status ?? 1)
