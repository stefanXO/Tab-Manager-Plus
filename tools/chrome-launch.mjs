// Starts the browser of every check and screenshot tool here (puppeteer-core).
// On Windows, Chrome (and Edge, Opera) with a new profile tests whether the
// Windows password is blank by signing in with an empty one. With a password
// set, each start is a failed sign-in, and too many of them can lock the Windows
// account (how many is a Windows setting). Chrome skips the test when "Local
// State" says that the password was checked after its last change, so a new
// profile gets that note first.
import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

function noteWindowsPassword(profile) {
	const file = join(profile, 'Local State')
	if (process.platform !== 'win32' || existsSync(file)) return
	// Chrome's clock: microseconds since 1601
	const now = (BigInt(Date.now()) + 11644473600000n) * 1000n
	writeFileSync(file, JSON.stringify({password_manager: {os_password_blank: false, os_password_last_changed: String(now)}}))
}

// puppeteer.launch(options); without a userDataDir the profile is a temporary
// one, deleted when the browser has exited, or at the latest when this process
// exits. After a failed start only then: the browser may still be starting, and
// would make the folder again without the note.
export async function launchBrowser(puppeteer, options) {
	if (options.userDataDir) {
		noteWindowsPassword(options.userDataDir)
		return puppeteer.launch(options)
	}
	const profile = mkdtempSync(join(tmpdir(), 'tmp-chrome-'))
	const remove = () => {
		process.off('exit', remove)
		try { rmSync(profile, {recursive: true, force: true, maxRetries: 5}) }
		catch (e) { console.error('could not delete the temporary profile ' + profile + ': ' + e.message) }
	}
	noteWindowsPassword(profile)
	try {
		const browser = await puppeteer.launch({...options, userDataDir: profile})
		browser.process()?.once('exit', remove)
		return browser
	} finally {
		// after puppeteer's own exit handler, which ends the browser first
		process.on('exit', remove)
	}
}
