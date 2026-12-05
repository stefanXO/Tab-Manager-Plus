// Renders images/browsers16.png and images/browsers32.png from the hand drawn images/browsers-small-*.svg
// (see small-icons.mjs, which writes those). The larger sizes are not touched. Run with `npm run icons:render`.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { launchChrome } from './chrome.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const browser = await launchChrome()
try {
	const page = await browser.newPage()
	for (const size of [16, 32]) {
		const svg = readFileSync(root + `images/browsers-small-${size}.svg`)
		await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 })
		await page.setContent(`<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${svg.toString('base64')}" width="${size}" height="${size}" style="display:block"></body></html>`)
		writeFileSync(root + `images/browsers${size}.png`, await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }))
		console.log(`images/browsers${size}.png`)
	}
} finally { await browser.close() }
