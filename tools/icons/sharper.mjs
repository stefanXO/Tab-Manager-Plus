// Crisper small versions of the existing icon, from images/browsers.svg only (no redraw): the SVG is rendered large
// in headless Chrome and shrunk here with a proper filter (premultiplied alpha), so the 16 and 32 px files keep the
// shapes, proportions and colours of the original. Variants (`npm run icons:render` writes B into images/; `-- --out some/dir` writes A, B and C there instead):
//   A  area (box) filter from 16x
//   B  Lanczos-3 from 16x, light unsharp mask
//   C  like B with a stronger unsharp mask
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { launchChrome } from './chrome.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const svg = readFileSync(root + 'images/browsers.svg')
const BIG = 512

async function renderBig(page, crop) {
	// crop = [x, y, size] in 512 units; the svg is drawn so that this square fills the BIG x BIG canvas
	const s = BIG / crop[2]
	const data = 'data:image/svg+xml;base64,' + svg.toString('base64')
	await page.setViewport({ width: BIG, height: BIG, deviceScaleFactor: 1 })
	await page.setContent(`<html><body style="margin:0;background:transparent;overflow:hidden"><img src="${data}" style="position:absolute;left:${-crop[0] * s}px;top:${-crop[1] * s}px;width:${512 * s}px;height:${512 * s}px"></body></html>`)
	await new Promise((r) => setTimeout(r, 200))
	return PNG.sync.read(await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: BIG, height: BIG } }))
}

const lanczos = (x) => { x = Math.abs(x); return x < 1e-9 ? 1 : x >= 3 ? 0 : 3 * Math.sin(Math.PI * x) * Math.sin(Math.PI * x / 3) / (Math.PI * Math.PI * x * x) }
const box = (x) => (Math.abs(x) <= 0.5 ? 1 : 0)

function resample(png, size, kernel, support) {
	const n = png.width, f = n / size
	// premultiplied float planes
	const src = new Float32Array(n * n * 4)
	for (let i = 0; i < n * n; i++) { const a = png.data[i * 4 + 3] / 255; for (let c = 0; c < 3; c++) src[i * 4 + c] = png.data[i * 4 + c] / 255 * a; src[i * 4 + 3] = a }
	const weights = (o) => {
		const centre = (o + 0.5) * f, lo = Math.floor(centre - support * f), hi = Math.ceil(centre + support * f)
		const idx = [], w = []; let sum = 0
		for (let i = lo; i <= hi; i++) { const k = kernel((i + 0.5 - centre) / f); if (k) { idx.push(Math.min(n - 1, Math.max(0, i))); w.push(k); sum += k } }
		return [idx, w.map((v) => v / sum)]
	}
	const tmp = new Float32Array(size * n * 4), out = new Float32Array(size * size * 4)
	for (let x = 0; x < size; x++) { const [idx, w] = weights(x); for (let y = 0; y < n; y++) for (let c = 0; c < 4; c++) { let v = 0; for (let k = 0; k < idx.length; k++) v += src[(y * n + idx[k]) * 4 + c] * w[k]; tmp[(y * size + x) * 4 + c] = v } }
	for (let y = 0; y < size; y++) { const [idx, w] = weights(y); for (let x = 0; x < size; x++) for (let c = 0; c < 4; c++) { let v = 0; for (let k = 0; k < idx.length; k++) v += tmp[(idx[k] * size + x) * 4 + c] * w[k]; out[(y * size + x) * 4 + c] = v } }
	return out
}

function unsharp(img, size, amount, radius) {
	// blur the premultiplied planes with a small gaussian, add amount * (img - blur)
	const r = Math.ceil(radius * 3), k = []; let s = 0
	for (let i = -r; i <= r; i++) { const v = Math.exp(-i * i / (2 * radius * radius)); k.push(v); s += v }
	const pass = (a, dx, dy) => { const o = new Float32Array(a.length); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let c = 0; c < 4; c++) { let v = 0; for (let i = -r; i <= r; i++) { const xx = Math.min(size - 1, Math.max(0, x + i * dx)), yy = Math.min(size - 1, Math.max(0, y + i * dy)); v += a[(yy * size + xx) * 4 + c] * k[i + r] } o[(y * size + x) * 4 + c] = v / s } return o }
	const bl = pass(pass(img, 1, 0), 0, 1), o = new Float32Array(img.length)
	for (let i = 0; i < img.length; i++) o[i] = img[i] + amount * (img[i] - bl[i])
	return o
}

function toPng(planes, size) {
	const p = new PNG({ width: size, height: size })
	for (let i = 0; i < size * size; i++) {
		const a = Math.min(1, Math.max(0, planes[i * 4 + 3]))
		for (let c = 0; c < 3; c++) p.data[i * 4 + c] = a > 0 ? Math.round(Math.min(1, Math.max(0, planes[i * 4 + c] / a)) * 255) : 0
		p.data[i * 4 + 3] = Math.round(a * 255)
	}
	return PNG.sync.write(p)
}

const outDir = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : root + 'images/'
mkdirSync(outDir, { recursive: true })
const browser = await launchChrome()
try {
	const page = await browser.newPage()
	const full = await renderBig(page, [0, 0, 512])
	for (const size of [16, 32]) {
		const v = {
			A: resample(full, size, box, 0.5),
			B: unsharp(resample(full, size, lanczos, 3), size, 0.5, 0.6),
			C: unsharp(resample(full, size, lanczos, 3), size, 1.1, 0.5),
		}
		if (process.argv.includes('--out')) for (const [name, planes] of Object.entries(v)) writeFileSync(`${outDir}/${name}-${size}.png`, toPng(planes, size))
		else writeFileSync(`${outDir}browsers${size}.png`, toPng(v.B, size))
	}
} finally { await browser.close() }
