// node clips.mjs [look search saved info options keys]   renders frames into out/work/<name>/frames (needs `node build-app.mjs` first)
// The seven clips of the 7.0.0 update page. Every clip is a script: the real popup (bundled from the working folder) in
// headless Chrome, real mouse / keyboard / drag events, a drawn cursor, one screenshot per frame.
import { serve, launch, openPopup, Recorder, FPS, SIZE, sleep, centre, settle, noCards, clickAt, themeFade, typeText, press, key, escape, scrollTo, Drag, work, easeIO } from "./lib.mjs";
import { join } from "node:path";
import { writeFileSync, mkdirSync } from "node:fs";

const LAYOUT = '.icon.windowaction[class*="-view"]';
const THEME = ".icon.windowaction.theme";
const REST = [470, 30];      // blank header: no hover card opens under the waiting mouse
// The pace: every duration below (waits, glides, typing, scrolls, fades) is multiplied by this in the helpers (lib.mjs
// Recorder.pace), so the clips are written at the old quick pace and a calmer or quicker cut is this one number.
export const PACE = 1.5;
const LEAD = 0.4;                              // seconds of untouched popup at the start (the loop blends the end into them when the end state differs)

// every clip: { seed, cards, loopFade (frames blended back into the start; 0 = the end state equals the start state), run(rec) }
export const clips = {};

const focusSearch = (page) => page.focus(".searchBoxInput");

/** Ctrl+click a tab: glide there, press with Control held. */
async function ctrlClick(rec, selector, move = 0.3) {
	await rec.moveTo(await centre(rec.page, selector), move);
	await rec.click({ ctrl: true });
	await settle(rec.page);
	await rec.wait(0.08);
}

// ---------------------------------------------------------------- 1. look
clips.look = {
	seed: { layout: "blocks", theme: "light" },
	cards: false,
	loopFade: 0,
	async run(rec) {
		const { page } = rec;
		await rec.wait(0.2);
		await rec.fade(1, 0.2);
		await clickAt(rec, LAYOUT, { move: 0.5 });           // Block -> Big Block
		await rec.wait(0.45);
		await clickAt(rec, LAYOUT, { move: 0 });             // -> Rows
		await rec.wait(0.45);
		await clickAt(rec, LAYOUT, { move: 0 });             // -> List
		await rec.wait(0.25);
		await scrollTo(rec, ".window-container", 330, 0.55);
		await rec.wait(0.35);
		await clickAt(rec, LAYOUT, { move: 0 });             // -> Block
		await rec.wait(0.3);
		await themeFade(rec, THEME);                         // Light -> Dark
		await rec.wait(0.4);
		await themeFade(rec, THEME, 0.45, 0);                // Dark -> System (light on this machine)
		await rec.wait(0.3);
		await rec.click(); await settle(page);               // System -> Light again: the same state as the start
		await rec.wait(0.25);
		await rec.moveTo(REST, 0.4);
		await rec.fade(0, 0.2);
		await rec.wait(0.1);
	},
};

// ---------------------------------------------------------------- 2. search
clips.search = {
	seed: { layout: "vertical", theme: "light" },
	cards: false,
	loopFade: 0,
	async run(rec) {
		const { page } = rec;
		await rec.wait(0.2);
		// the "?" at the right end of the search box opens the help card (hover); the cursor is hidden at both ends
		await rec.fade(1, 0.15);
		await rec.moveTo(await centre(page, ".search-help-icon"), 0.45);
		await rec.wait(1.5);
		await rec.moveTo(REST, 0.35);
		await rec.fade(0, 0.15);
		await rec.wait(0.2);
		await focusSearch(page);
		await typeText(rec, "react", 11);
		await rec.wait(0.55);
		await escape(rec);
		await rec.wait(0.15);
		await typeText(rec, "u:github", 14);
		await rec.wait(0.35);
		await typeText(rec, " -issues", 14);
		await rec.wait(0.55);
		await escape(rec);
		await rec.wait(0.1);
		await rec.fade(1, 0.15);
		await clickAt(rec, ".icon.windowaction.duplicates", { move: 0.4 });
		await rec.wait(0.7);
		await escape(rec);                                  // duplicates off again
		await clickAt(rec, ".icon.windowaction.recent", { move: 0.35 });
		await rec.wait(0.5);
		await clickAt(rec, ".icon.windowaction.recent", { move: 0 });
		await rec.wait(0.55);
		await escape(rec);
		await rec.wait(0.1);
		await rec.moveTo(REST, 0.3);
		await rec.fade(0, 0.15);
		await rec.wait(0.1);
	},
};

// ---------------------------------------------------------------- 3. saved
clips.saved = {
	seed: { layout: "horizontal", theme: "light", noAsleep: true },
	cards: false,
	loopFade: Math.round(LEAD * PACE * FPS),
	async run(rec) {
		const { page } = rec;
		const sessionIds = () => page.evaluate(() => [...document.querySelectorAll(".session")].map((e) => e.id));
		await rec.wait(LEAD);
		await rec.fade(1, 0.15);
		// 1. three tabs, saved together as a new saved window
		const before = await sessionIds();
		for (const id of ["#tab-3", "#tab-4", "#tab-8"]) await ctrlClick(rec, id, 0.25);
		await clickAt(rec, ".icon.windowaction.save-tabs", { move: 0.4 });
		await rec.wait(0.4);
		const id = (await sessionIds()).find((i) => !before.includes(i));
		// 2. its name opens the name / colour screen; a colour is picked
		await clickAt(rec, "#" + id + " .windowName", { move: 0.35 });
		await rec.wait(0.4);
		await clickAt(rec, ".colors-box .icon.color9", { move: 0.3 });
		await rec.wait(0.2);
		// 3. two saved tabs dragged into an open window (real drag events, the stack follows the pointer)
		await ctrlClick(rec, "#sessiontab_s1_1", 0.3);
		await ctrlClick(rec, "#sessiontab_s1_3", 0.2);
		const drag = new Drag(rec);
		await drag.start("#sessiontab_s1_3", { move: 0.1 });
		await drag.to(await centre(page, "#tab-12"), 0.5);
		await rec.wait(0.2);
		await drag.drop();
		await rec.wait(0.35);
		// 4. s:tax selects the saved matches; Ctrl+Delete deletes them (Undo notice), Ctrl+Z brings them back
		await rec.moveTo(REST, 0.3);
		await focusSearch(page);
		await typeText(rec, "s:tax", 12);
		await rec.wait(0.3);
		await press(rec, "Tab");                     // the focus leaves the box (there Ctrl+Delete would delete a word)
		await press(rec, "Delete", { ctrl: true });
		await rec.wait(0.85);
		await press(rec, "z", { ctrl: true });
		await rec.wait(0.5);
		await escape(rec);
		await rec.fade(0, 0.2);
		await rec.wait(0.1);
	},
};

// ---------------------------------------------------------------- 4. info
clips.info = {
	seed: { layout: "blocks", theme: "light" },
	cards: true,
	loopFade: 0,
	async run(rec) {
		const { page } = rec;
		rec.quiet = true;
		await rec.wait(0.15);
		await rec.fade(1, 0.15);
		await rec.moveTo(await centre(page, "#tab-15"), 0.45);                    // a tab
		await rec.wait(0.95);
		await rec.moveTo(await centre(page, "#window-103 .windowName"), 0.45);    // a window title
		await rec.wait(1.0);
		await rec.moveTo(REST, 0.3);
		await ctrlClick(rec, "#tab-2", 0.35);
		await ctrlClick(rec, "#tab-4", 0.25);
		await rec.moveTo(await centre(page, ".icon.windowaction.trash"), 0.4);    // a button of the bottom bar
		await rec.wait(1.0);
		await escape(rec);
		await rec.moveTo(REST, 0.35);
		await rec.fade(0, 0.15);
		await rec.wait(0.1);
	},
};

// ---------------------------------------------------------------- 6. keys
// The keyboard cursor (new in 7.0.0): the arrows walk a ring from tab to tab, Space selects the ring's tab, Shift+arrow
// selects as it goes, Ctrl+arrow walks out of a search box with text, Tab reaches the buttons. No mouse: the key just
// pressed is shown as a key cap (lib.mjs key(), KEYCAP_JS). Paced so every cap stays >= 0.85 s and every change is
// followed by >= 0.55 s of stillness (TAP: the same key again, NEXT: before another key; both times PACE).
const TAP = 0.37, NEXT = 0.57;
/** The header goes back to its summary when it idles (TabManager.hoverIcon's 15 s timeout, or the pointer moving over the
 *  header): done here as a mouseover on the blank header at once. The real 15 s timeout is switched off in every clip
 *  (noHeaderTimeout): it ran on wall-clock time, which the frame-by-frame recording stretches, so it fired at a random frame
 *  (the "Tip:" line popped up mid-clip in `saved`, and the loop point of `look` / `search` differed by that line). */
const noHeaderTimeout = (page) => page.evaluate(() => { const st = window.setTimeout; window.setTimeout = (f, d, ...a) => (d === 15000 ? 0 : st(f, d, ...a)); });
const headerIdle = (page) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })), REST);
clips.keys = {
	seed: { layout: "blocks", theme: "light" },
	cards: false,
	loopFade: Math.round(LEAD * PACE * FPS),      // the header keeps its last line and the focus moved: a short dissolve back
	async run(rec) {
		const { page } = rec;
		await rec.wait(LEAD + 0.4);                   // LEAD is blended into the end; 0.6 s of stillness stays before the first key
		// the ring walks two tabs, Space selects the second
		await key(rec, "ArrowRight"); await rec.wait(TAP);
		await key(rec, "ArrowRight"); await rec.wait(NEXT);
		await key(rec, " "); await rec.wait(NEXT);                       // "Selected 1 tab"
		// two on, Space again: two selected, the first stays
		await key(rec, "ArrowRight"); await rec.wait(TAP);
		await key(rec, "ArrowRight"); await rec.wait(NEXT);
		await key(rec, " "); await rec.wait(NEXT);
		// Shift+arrow selects every tab it lands on
		await key(rec, "ArrowRight", ["Shift"]); await rec.wait(TAP);
		await key(rec, "ArrowRight", ["Shift"]); await rec.wait(NEXT);
		await key(rec, "Escape"); await headerIdle(page); await rec.wait(NEXT);
		// a search, then Ctrl+arrow walks the matches while the text stays
		await page.focus(".searchBoxInput");
		await typeText(rec, "git", 8);
		await rec.wait(0.35);
		await key(rec, "ArrowRight", ["Control"]); await rec.wait(TAP);
		await key(rec, "ArrowRight", ["Control"]); await rec.wait(NEXT);
		await key(rec, "Escape"); await headerIdle(page); await rec.wait(NEXT);
		// Enter with nothing selected switches to the cursor tab: Left from the current window's active tab wraps to the last
		// tab of Research, Enter makes it the active tab and Research the current window (its outline). In the real popup
		// the popup closes; here the fake worker switches (fake-browser.js focus_on_tab_and_window) and the page stays
		await key(rec, "ArrowLeft"); await rec.wait(NEXT);
		await key(rec, "Enter"); await settle(page, 300); await rec.wait(0.6);   // 0.9 s to see the outline move
		// Tab reaches the buttons (focus ring): the first press goes to the header, the second to the first window's star
		await key(rec, "Tab"); await rec.wait(TAP);
		await key(rec, "Tab"); await rec.wait(0.6);
		// Esc (in the real popup it would close it): the focus leaves the button
		await key(rec, "Escape"); await page.evaluate(() => document.activeElement?.blur()); await settle(page);
		await rec.wait(0.5);
	},
};

// ---------------------------------------------------------------- 7. popout (7.1.0)
// A composed stage (stage.html): the top right corner of a neutral browser window on a plain desktop, the real popup hanging under
// our toolbar icon (an iframe of the built app, `popup.html?popup`, scaled 0.8), and a second iframe, `popup.html?popout=true`,
// inside a window frame with a title bar. The pop-out button is clicked for real; the popup then closes and the window opens at the
// same place; the title bar drags it out over the desktop, its bottom left corner resizes it far past the popup's size (the iframe's
// CSS size follows every frame, the real page reflows), and a click on a Work tab switches the browser's tab strip in the background
// (the fake worker posts the switch to the stage). The end (big window) differs from the start: loopFade dissolves back.
const IFR = { popup: "#fa", popout: "#fo" };
/** Where `sel` of the page inside an iframe is, in stage px (the iframe is scaled by its transform). */
async function inFrame(page, which, sel, fx = 0.5, fy = 0.5) {
	const f = await (await page.$(IFR[which])).contentFrame();
	const r = await f.evaluate((sel) => { const el = document.querySelector(sel); el.scrollIntoView({ block: "nearest" }); const b = el.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; }, sel);
	const box = await page.evaluate((s) => { const e = document.querySelector(s), b = e.getBoundingClientRect(); return [b.left, b.top, b.width / e.offsetWidth]; }, IFR[which]);
	return [box[0] + (r[0] + r[2] * fx) * box[2], box[1] + (r[1] + r[3] * fy) * box[2]];
}
/** The real mouse and the cursor along a cubic curve through p0..p3 (a drag that is not a straight line), one frame per step. */
async function curve(rec, [p0, p1, p2, p3], sec, { settleEach = false } = {}) {
	const k = Math.max(1, Math.round(sec * rec.pace * FPS));
	for (let i = 1; i <= k; i++) {
		const t = easeIO(i / k), u = 1 - t;
		const at = (c) => u * u * u * p0[c] + 3 * u * u * t * p1[c] + 3 * u * t * t * p2[c] + t * t * t * p3[c];
		rec.pos = [at(0), at(1)];
		await rec.page.mouse.move(rec.pos[0], rec.pos[1]);
		if (settleEach) await rec.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		await rec.frame();
	}
}
/** The popout clip for one browser's look (stage.html ?browser=): the Chrome file is `popout`, the Firefox one `popout-firefox`. */
const popoutClip = (browser) => ({
	seed: { layout: "vertical", theme: "light", activeMarked: true, tabWidth: 500, tabHeight: 480 },
	url: "/stage.html?browser=" + browser,
	ready: () => [...document.querySelectorAll("iframe")].every((f) => f.contentDocument && f.contentDocument.querySelectorAll(".window").length >= 3),
	cards: true,
	loopFade: Math.round(LEAD * PACE * FPS),
	async run(rec) {
		const { page } = rec;
		// both pages: the header's 15 s idle timeout off and the plain header (as every clip); no hover cards of tabs in the window
		for (const id of ["#fa", "#fo"]) {
			const f = await (await page.$(id)).contentFrame();
			await noHeaderTimeout(f);
			await f.evaluate(([x, y]) => document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })), [150, 30]);
		}
		await (await (await page.$("#fo")).contentFrame()).evaluate(() => { const s = document.createElement("style"); s.textContent = ".stats-card{display:none !important}"; document.head.appendChild(s); });
		const stage = (fn, ...a) => page.evaluate(fn, ...a);
		rec.resend = true;                                                 // see Recorder.frame: the iframe's hover state survives the screenshots
		rec.pos = [640, 230];
		await rec.wait(LEAD + 0.3);                                       // 1. the browser corner, the popup under the icon
		await rec.fade(1, 0.12);
		await rec.moveTo(await inFrame(page, "popup", ".icon.windowaction.popout"), 0.5);   // 2. the pop-out button, its help card
		await rec.wait(0.85);
		await rec.click(); await settle(page);                           // really sends open_popout
		await rec.wait(0.15);
		// 3. the popup closes, the window opens in its place (a short dissolve)
		const k = Math.round(0.25 * rec.pace * FPS);
		for (let i = 1; i <= k; i++) { await stage((p) => window.__stage.swap(p), i / k); await rec.frame(); }
		await rec.wait(0.3);
		// 4. the title bar is grabbed and the window dragged out over the desktop, along a curve
		const t0 = await stage(() => window.__stage.title());
		await rec.moveTo(t0, 0.4);
		await page.mouse.down(); await rec.wait(0.08);
		// out over the free desktop, its top below the browser's toolbar: the toolbar with our icon stays in view for the rest of the clip
		const w0 = await stage(() => window.__stage.win());
		const t1 = [t0[0] + (392 - w0.x), t0[1] + (102 - w0.y)];
		await curve(rec, [t0, [t0[0] + 70, t0[1] + 95], [t1[0] - 150, t1[1] + 80], t1], 0.95);
		await page.mouse.up(); await rec.wait(0.35);
		// 5. its bottom left corner is pulled out to the bottom left: much larger than the popup can be
		const c0 = await stage(() => window.__stage.corner());
		await rec.moveTo([c0[0] + 2, c0[1] - 2], 0.5);
		rec.shape = "resize";                                              // the diagonal double arrow while the corner is under the pointer and dragged
		await page.mouse.down(); await rec.wait(0.08);
		const c1 = [26, 584];
		await curve(rec, [rec.pos, [rec.pos[0] - 90, rec.pos[1] + 30], [c1[0] + 120, c1[1] - 40], c1], 1.1, { settleEach: true });
		await page.mouse.up(); rec.shape = "arrow"; await settle(page, 200); await rec.wait(0.4);
		// 6. a click on a Work tab: the window stays, the ACTIVE badge moves, the browser behind follows
		await rec.moveTo(await inFrame(page, "popout", "#tab-4", 0.45), 0.55);
		await rec.click(); await settle(page, 200);
		await rec.wait(0.95);
		// 7. out of the way, hold, dissolve back to the start
		await rec.moveTo([640, 230], 0.45);
		await rec.fade(0, 0.15);
		await rec.wait(0.7);
	},
});
clips.popout = popoutClip("chrome");
clips["popout-firefox"] = popoutClip("firefox");

// ---------------------------------------------------------------- 5. options
// A settings file to import: one setting differs from the defaults (Count Tabs off: the switch flips, the popup itself looks the same after closing the options, which keeps the loop clean)
mkdirSync(work, { recursive: true });
const IMPORT_FILE = join(work, "settings-backup.json");
writeFileSync(IMPORT_FILE, JSON.stringify({
	format: "tab-manager-plus-export", version: 1, kind: "settings", extension: "7.0.0", exported: "2030-06-01T12:00:00.000Z",
	settings: { badge: false },
}, null, 2));

/** Scrolls the options screen so that the element described by `what` ({css} | {box: title} | {sw: switch label}) sits `offset` px under the top of its scroller. */
async function optionsScroll(rec, what, offset, sec) {
	const top = await rec.page.evaluate((what, offset) => {
		const el = what.css ? document.querySelector(what.css)
			: what.box ? [...document.querySelectorAll(".optionsBox h4")].find((h) => h.textContent.trim() === what.box).closest(".optionsBox")
			: [...document.querySelectorAll(".toggle-box")].find((b) => b.querySelector(":scope > .textlabel")?.textContent.trim() === what.sw);
		const c = document.querySelector(".options-container");
		return el.getBoundingClientRect().top - c.getBoundingClientRect().top + c.scrollTop - offset;
	}, what, offset);
	await scrollTo(rec, ".options-container", Math.max(0, top), sec);
}

clips.options = {
	seed: { layout: "blocks", theme: "light" },
	cards: false,
	loopFade: 0,
	async run(rec) {
		const { page } = rec;
		await rec.wait(0.15);
		await rec.fade(1, 0.15);
		await clickAt(rec, ".icon.windowaction.options", { move: 0.4 });
		await rec.wait(0.35);
		// the Donate and Rate switch, then the settings backup: Export, then Import with a prepared file
		await optionsScroll(rec, { sw: "Donate and Rate buttons" }, 150, 0.4);
		await rec.wait(0.4);
		await optionsScroll(rec, { box: "Settings backup" }, -90, 0.4);
		await rec.wait(0.1);
		await clickAt(rec, "#settings_export", { move: 0.4 });
		await rec.wait(0.3);
		await rec.moveTo(await centre(page, "#settings_import", 0.12, 0.5), 0.4);
		const [chooser] = await Promise.all([page.waitForFileChooser(), rec.click()]);
		await chooser.accept([IMPORT_FILE]);
		await settle(page, 300);
		await rec.wait(0.85);
		// and the keyboard shortcuts list
		await optionsScroll(rec, { css: ".shortcut-list" }, 120, 0.45);
		await rec.wait(0.6);
		await page.evaluate(() => document.querySelector(".notice-close")?.click());   // the notice goes away with the options screen
		await clickAt(rec, ".icon.windowaction.options", { move: 0.4 });          // close the options again
		await rec.wait(0.2);
		await rec.moveTo(REST, 0.3);
		await rec.fade(0, 0.2);
		await rec.wait(0.1);
	},
};

// ---------------------------------------------------------------- window-order (7.1.0)
// The header's Window order button: the menu opens, Name lists the windows A to Z (Life, Research, Work), Name again
// turns it around, Last active puts everything back, and the button closes the menu: the end state is the start state.
const SORT = ".icon.windowaction.sort";
// the menu's rows by place: 1 Last active .. 6 Position on screen (its heading is the menu's first child)
const sortRow = (n) => `.sort-menu > [role="menuitemradio"]:nth-child(${n + 1})`;
clips["window-order"] = {
	seed: { layout: "horizontal", theme: "light" },
	cards: false,
	loopFade: 0,
	async run(rec) {
		const { page } = rec;
		await rec.wait(0.3);
		await rec.fade(1, 0.2);
		await clickAt(rec, SORT, { move: 0.5 });                     // the menu opens
		await rec.wait(0.7);
		await clickAt(rec, sortRow(3), { move: 0.35, fx: 0.3 });     // Name: A to Z
		await rec.wait(0.9);
		await rec.click(); await settle(page);                       // Name again: Z to A
		await rec.wait(0.9);
		await clickAt(rec, sortRow(2), { move: 0.3, fx: 0.3 });      // Order opened: the windows hold still
		await rec.wait(0.8);
		await clickAt(rec, sortRow(1), { move: 0.3, fx: 0.3 });      // Last active: as it was
		await rec.wait(0.6);
		await clickAt(rec, SORT, { move: 0.4 });                     // the menu closes
		await rec.wait(0.3);
		await rec.moveTo(REST, 0.4);
		await rec.fade(0, 0.2);
		await rec.wait(0.1);
	},
};

const only = process.argv.slice(2);
const names = only.length ? only : Object.keys(clips);
const { server, origin } = await serve();
const browser = await launch();
for (const name of names) {
	const c = clips[name];
	const t0 = Date.now();
	const page = await openPopup(browser, origin, { seed: c.seed, ...(c.url ? { url: c.url } : {}), ...(c.ready ? { ready: c.ready } : {}) });
	if (!c.cards) await noCards(page);
	const dl = join(work, "dl"); mkdirSync(dl, { recursive: true });
	await (await browser.target().createCDPSession()).send("Browser.setDownloadBehavior", { behavior: "allowAndName", downloadPath: dl, browserContextId: page.browserContext().id });
	await noHeaderTimeout(page);
	await page.mouse.move(REST[0], REST[1]);
	await headerIdle(page);                       // every clip starts with the plain header (no "Tip:" line), as it ends
	await sleep(500);
	const dir = join(work, name);
	mkdirSync(dir, { recursive: true });
	const rec = new Recorder(page, join(dir, "frames"));
	rec.pos = [...REST];
	rec.pace = PACE;
	await c.run(rec);
	writeFileSync(join(dir, "meta.json"), JSON.stringify({ frames: rec.n, fps: FPS, loopFade: c.loopFade }));
	console.log(name, rec.n, "frames", (rec.n / FPS).toFixed(2) + "s", "in", ((Date.now() - t0) / 1000).toFixed(0) + "s");
	await page.close();
}
await browser.close(); server.close();
