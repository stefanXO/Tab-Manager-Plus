// Draws the 16 and 32 px toolbar icons (images/browsers16.png, browsers32.png) by hand on the pixel grid: the three
// windows of images/browsers.svg (amber at the back, green, coral in front with the raised tab), fewer details,
// every edge on a pixel, and a 1 px translucent white halo so the dark outline still reads on a dark toolbar.
// Writes images/browsers-small-16.svg and -32.svg; `npm run icons:render` turns them into the PNGs.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const C = { line: '#4C4C4C', bar: '#A5A5A5', tab: '#F75631',
	front: ['#FCBB9A', '#FC8059'], mid: ['#A3CCAA', '#80A886'], back: ['#FED766', '#E8BA52'] }

function build(size, wins, tab, o, haloOpacity) {
	const halo = `fill="#fff" fill-opacity="${haloOpacity}"`
	const r = []
	const R = (x, y, w, h, fill, extra = '') => r.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${extra}/>`)
	// halo first: every shape grown by 1 px
	if (haloOpacity) for (const w of wins) r.push(`<rect x="${w.x - 1}" y="${w.y - 1}" width="${w.w + 2}" height="${w.h + 2}" ${halo}/>`)
	if (haloOpacity) r.push(`<rect x="${tab.x - 1}" y="${tab.y - 1}" width="${tab.w + 2}" height="${tab.h + 2}" ${halo}/>`)
	for (const w of wins) {
		R(w.x, w.y, w.w, w.h, C.line)
		R(w.x + o, w.y + o, w.w - 2 * o, w.h - 2 * o, w.c[0])
		R(w.x + o, w.y + o, w.w - 2 * o, o + (size > 16 ? 1 : 0), C.bar)           // title bar
		for (const b of w.bars || []) R(w.x + b[0], w.y + b[1], b[2], b[3], w.c[1])  // content bars
		for (const d of w.dots || []) R(w.x + d[0], w.y + d[1], d[2], d[2], C.line)
	}
	// the raised tab of the front window, its inside open to the window below
	R(tab.x, tab.y, tab.w, tab.h, C.line)
	R(tab.x + o, tab.y + o, tab.w - 2 * o, tab.h - o, C.tab)
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" shape-rendering="crispEdges">\n${r.join('\n')}\n</svg>\n`
}

// 16 px: windows 10 x 7, 1 px outline, front at (0,3), middle (3,6), back (6,9). No room for a halo: the pastel fills
// carry the shape on a dark toolbar.
const s16 = build(16, [
	{ x: 6, y: 9, w: 10, h: 7, c: C.back, bars: [[2, 3, 6, 1]] },
	{ x: 3, y: 6, w: 10, h: 7, c: C.mid, bars: [[2, 3, 6, 1]] },
	{ x: 0, y: 3, w: 10, h: 7, c: C.front, bars: [[1, 3, 8, 1], [1, 5, 5, 1]] },
], { x: 1, y: 0, w: 5, h: 4 }, 1, 0)

// 32 px: windows 18 x 14, 2 px outline, 1 px half-opaque white halo, front at (1,6), middle (7,11), back (13,16); title bar 3 px with dots.
const s32 = build(32, [
	{ x: 13, y: 16, w: 18, h: 14, c: C.back, bars: [[4, 8, 10, 2], [4, 11, 6, 1]], dots: [[13, 2 + 1, 2]] },
	{ x: 7, y: 11, w: 18, h: 14, c: C.mid, bars: [[4, 8, 10, 2], [4, 11, 6, 1]], dots: [[13, 3, 2]] },
	{ x: 1, y: 6, w: 18, h: 14, c: C.front, bars: [[4, 7, 10, 2], [4, 10, 6, 2]], dots: [[9, 3, 2], [13, 3, 2]] },
], { x: 3, y: 2, w: 8, h: 7 }, 2, 0.5)

const root = fileURLToPath(new URL('../../', import.meta.url))
writeFileSync(root + 'images/browsers-small-16.svg', s16)
writeFileSync(root + 'images/browsers-small-32.svg', s32)
