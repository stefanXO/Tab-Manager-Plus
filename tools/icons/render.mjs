// Renders the extension icons: images/icon-<n>.png from images/icon.svg (48 and up) and images/icon-small.svg (16, 32),
// and the Firefox listing icons in store/firefox/icon/. Run with `npm run icons:render`.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { launchChrome } from './chrome.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const big = readFileSync(root + 'images/icon.svg', 'utf8')
const small = readFileSync(root + 'images/icon-small.svg', 'utf8')
const jobs = [
	[16, small, 'images/icon-16.png'], [32, small, 'images/icon-32.png'],
	[48, big, 'images/icon-48.png'], [64, big, 'images/icon-64.png'], [128, big, 'images/icon-128.png'], [256, big, 'images/icon-256.png'],
	[32, small, 'store/firefox/icon/icon-32x32.png'], [64, big, 'store/firefox/icon/icon-64x64.png'], [128, big, 'store/firefox/icon/icon-128x128.png'],
]
const browser = await launchChrome()
try {
	const page = await browser.newPage()
	for (const [size, svg, out] of jobs) {
		await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 })
		const data = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
		await page.setContent(`<html><body style="margin:0;background:transparent"><img src="${data}" width="${size}" height="${size}" style="display:block"></body></html>`)
		writeFileSync(root + out, await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }))
		console.log(out, size)
	}
} finally { await browser.close() }
