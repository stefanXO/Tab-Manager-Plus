# 7.0.0 update page clips (2026-10-08)

Nine short silent looping clips of the real Tab Manager Plus popup: six for the 7.0.0 changelog (`features/7.0.0/`), three (`popout`, `popout-firefox`, `window-order`) for 7.1.0 (`features/7.1.0/`).
The popup is bundled from the **working folder** (`src/`, `css/`, `popup.html`, uncommitted work included) against a
fake browser, driven in its own headless Chrome (never the maintainer's browser, no port 9222, no real profile) with real
mouse, keyboard and CDP drag events, and a drawn cursor with the v4 click ripple. Nothing in the repo outside this folder is read
for writing or changed; everything generated goes to the gitignored `app/` and `out/`.

## Re-render (one command)

    npm run clips                              # build the popup, record all eight clips, encode out/final/
    npm run clips -- info saved                # only some clips
    node tools/clips/render.mjs --list         # the clip names (no build, no Chrome)
    node tools/clips/render.mjs --no-build keys   # reuse app/

That is `build-app.mjs` (popup -> `app/`, Chrome build), `clips.mjs [names]` (frames -> `out/work/<name>/frames/*.png`,
`meta.json`) and `encode.mjs [names]` (frames -> `out/final/`, sheets); each can be run on its own from `tools/clips/`. About 4 minutes for all eight. Needs Chrome
(found like `tools/css-baseline`: `CHROME_PATH`, then a pinned build in `~/.cache/puppeteer`, then the system Chrome), `ffmpeg` / `ffprobe`
(on PATH, or `FFMPEG=<path to ffmpeg>`, `FFPROBE` if ffprobe is not next to it), and `puppeteer-core` / `esbuild` from the repo's `node_modules`.

## Output

All eight: **1280x960** (the popup at its natural 800x600 CSS size, rendered at scale 1.6, no resampling), 30 fps (24 fps where
the 600 KB webm budget needed it), no audio, light theme unless noted. In `out/final/`: `<name>.webm` (VP9, yuv420p), `<name>.mp4`
(H.264 main, CRF 27, faststart), `<name>.jpg` (poster). Frame strips: `sheet-<name>.png` (8 frames of the finished mp4),
`loop-<name>.png` (the last 3 frames, then the first 3, to check the loop point). `out/final/sizes.json` has the sizes.

| clip | s | shows |
|---|---|---|
| `look` | 9.4 | layout button Block -> Big Block -> Rows -> List (recency bars, playing / muted / asleep badges; scrolled down to the Life window), -> Block; header theme button Light -> Dark -> System -> Light with a smooth crossfade |
| `search` | 10.2 | List view: `react` (bold matches), `u:github`, ` -issues` appended, Esc; Highlight Duplicates (only the extra copies selected); the recent-tabs clock twice (two steps light up); Esc |
| `saved` | 11.6 | Rows view: 3 tabs Ctrl+clicked, "Save selected tabs" (new saved window on top), its name opens the name / colour screen, a colour is picked (it closes); two saved tabs Ctrl+clicked and dragged into the Life window (real drag, the "2 tabs" stack follows the pointer); `s:tax` selects the saved matches, Ctrl+Delete, the Undo notice, Ctrl+Z |
| `info` | 9.4 | hover card of a tab (the muted Lofi tab), the window card of Research with the monitor map (monitor 2 of 2), the bottom-bar trash button with 2 tabs selected: card with the Ctrl Del key caps |
| `options` | 9.8 | options screen: the Donate and Rate switch, Settings backup: Export Settings click, Import Settings with a prepared file (`out/work/settings-backup.json`, written by `clips.mjs`, real file chooser): grey notice "Settings imported: 1 setting changed (Count Tabs)" and the Count Tabs switch flips; then the keyboard shortcuts list; the options close |
| `keys` | 14.9 | the keyboard cursor, no mouse, Block view: Right x2 (the ring walks), Space ("Selected 1 tab"), Right x2, Space (2 selected), Shift+Right x2 (4 selected), Esc; `git` typed, Ctrl+Right x2 (the ring walks the matches, the text stays), Esc; Left (wraps to the last Research tab), Enter (switches to it: Research becomes the current window, its outline moves); Tab x2 (the header, then the focus ring on the Work window's star), Esc. Each key shown as a key cap bottom right |
| `popout` | 13.7 | 7.1.0, on a composed stage: the top right corner of a neutral browser window on a desktop, the real popup (List view, scale 0.8) under our toolbar icon; hover on the pop-out button (help card), click; the popup closes and a window of its own (title bar, shadow) opens in its place; its title bar is dragged along a curve out over the desktop; its bottom left corner is pulled out to a window far larger than the popup (the page reflows live, more of the list shows); a click on a Work tab keeps the window open, the ACTIVE badge moves and the browser's tab strip behind follows; dissolves back |
| `popout-firefox` | 13.7 | the same story with a Firefox look (`stage.html?browser=firefox`, the Firefox build of the popup in `app/ff/`): pill tabs, back / forward / reload, a centred address field, puzzle button, our icon, the menu button; the popup as a rounded panel; the pop-out window with Firefox's slim address row ("Extension (Tab Manager Plus)" and a greyed moz-extension address) |
| `window-order` | 10.9 | 7.1.0, Rows view: the header's Window order button opens its menu; Name (the cards go to Life, Research, Work), Name again (Z to A), Order opened, Last active; the button closes the menu. Ends in the state it starts in |

## Pace

`clips.mjs` `PACE = 1.5`: the scripts keep their old (quick) timings and every duration is multiplied in the helpers
(`Recorder.wait / moveTo / fade`, `themeFade`, `typeText`, `scrollTo`, `Drag.to` read `rec.pace`), so a calmer or quicker cut is
one number. The click ripple and the key-cap hold are absolute. Budget per webm (`encode.mjs` `LIMIT`): 600 KB (was 400 KB
before the slower pace; the ladder stays CRF 34/36/38 at 30 fps, then 24 fps).

## Key caps (`keys`)

`lib.mjs` `key(rec, key, mods)` presses a real key (CDP) and shows it in an overlay drawn by the recorder page, outside the
popup DOM like the cursor: bottom right above the bottom bar, one cap per key joined by "+" ("→", "Space", "Shift + →",
"Ctrl + →", "Tab", "Esc"), styled like the popup's light-theme `<kbd>` (#f3f5f6 on white gradient, #cccccc border, a thicker
bottom edge, 8 px radius, 24-30 px type = 38-48 px in the video). In over 0.08 s, held 0.85 s, out over 0.3 s, pressed look
for 0.1 s; a new key replaces it at once. The script leaves >= 0.55 s after each press (0.85 s before a different key).

## Loops

`look`, `search`, `info`, `options` end in the state they start in (cursor hidden at both ends). `saved` cannot (a new saved window
and two dropped tabs stay): it records 0.4 s of untouched popup first and the last 0.4 s are cross-faded into them
(`loopFade` in `clips.mjs`, handled in `encode.mjs`), so the loop is a short dissolve (0.6 s at PACE 1.5). `keys` does the same
(its header keeps its last line and the focus moved).

## Pop-out window (`popout`, `popout-firefox`)

Staged in `stage.html` (served by `lib.mjs` `serve`, next to the scripts, not in the generated `app/`): 800x600 CSS px like the other clips.
`?browser=chrome|firefox` picks the drawing, one file for both. A neutral browser corner (tab strip with four tabs, toolbar, our own
`images/browsers48.png`, a placeholder page; plain greys, no logo or wordmark) on a plain desktop, with desktop visible to the right and below.
Chrome: flat tabs, three dots, a popup hanging under the icon. Firefox: a floating pill for the active tab, back / forward / reload, a centred address
field, a puzzle-piece extensions button, our icon, the three-line menu, the popup as a rounded panel with a soft shadow aligned to the toolbar's right edge, and in the
pop-out window Firefox's slim read-only address row under the title bar. The popup is a real iframe of the built app (`popup.html?popup`, `tabWidth 500 x tabHeight 480` seeded, scaled
0.8 by a CSS transform; real mouse events pass through it); the Firefox variant loads the Firefox bundle (`build-app.mjs` builds it into `app/ff/`, `IS_FIREFOX`: Firefox sizing,
the Rate help, the delayed tab switch message, which the fake worker answers at once). A second iframe (`popout=true`) sits in a window frame with a drawn title bar, hidden until the click; both
load at the start, so the swap is a dissolve between two real pages (`window.__stage.swap`). The title bar and the bottom left corner handle use pointer capture: the clip's real mouse press /
move / release (a cubic curve per frame, `curve()` in `clips.mjs`) moves the frame and, while resizing, sets the pop-out iframe's CSS width and height every frame, so the real page reflows (`settleEach`
waits two animation frames). The window is dragged to the free desktop with its top below the browser's toolbar and grown to the bottom left, so the toolbar with our icon stays in view at the end;
the drawn cursor is the diagonal double arrow (`rec.shape = "resize"`) while the corner is under the pointer and dragged. The fake worker posts a tab switch to the stage (`parent.postMessage`), which
moves the browser's active tab (the first four Work tabs). The clip seeds `activeMarked`: the fake marks each window's active tab `highlighted` as a real browser does, which the list draws as the ACTIVE
badge (other clips keep the css-baseline data). Loop: `loopFade` as `keys` (end: big window, start: popup). Encoding: 24 fps (30 fps did not fit 600 KB); `encode.mjs` allows these two up to 900 KB.

**The hover card must not flicker (`Recorder.resend`).** With the popup in an iframe, every `page.screenshot` (captureScreenshot with a clip scale) makes Chrome send the iframe a mouseleave and a new
mouseover for the pointer at rest, every frame or two (40 frames at rest: 126-133 mouseleaves, 0 without screenshots); the popup closes its hover card on a mouseleave (`statsHover.ts`), and the card
was there in one frame and gone in the next. The scale 0.8, the cursor overlay and the hidden pop-out iframe are not the cause (measured separately). The stage clips set `rec.resend`: the pointer position is sent again
right after each screenshot, which restores the iframe's hover state before anything leaves (0 mouseleaves). A full-frame page (the other clips) is not affected.
Check: decode the finished webm, count the near-white pixels in the card's area per frame (about 6,000 without the card, about 36,000 with it): constant over the whole hover (41 frames) now, alternating before.

## Files

- `render.mjs` (the one command), `build-app.mjs`, `clips.mjs` (one script per clip, timings in seconds), `lib.mjs` (server, Chrome, cursor, recorder, real
  drag helpers), `encode.mjs` (ffmpeg; size ladder 30 fps CRF 34/36/38, then 24 fps CRF 36..43 until <= 600 KB).
- `fake-browser.js`: **its own copy** of `tools/css-baseline/fake-browser.js` (not the one in `tools/store-shots/`, which is data-driven from
  `shots.json` and shows different tab states; this one keeps the css-baseline's pinned / sleeping / playing / muted tabs and its saved
  sessions, which the `look`, `info` and `saved` clips need) with: its import path, `runtime.getManifest` (Export
  Settings needs it), the "Tax 2029" saved tabs retitled so `s:tax` finds them, a `noAsleep` seed, and the worker's
  `focus_on_tab_and_window` (Enter on the keyboard cursor): the tab becomes its window's active tab, that window the focused one
  (`getCurrent` / `getLastFocused` follow), and `tabs.onActivated` / `windows.onFocusChanged` really fire. The harness page
  is not `?popup`, so the popup does not `window.close()` after switching.
- `build-app.mjs` reads esbuild / react from the repo's `node_modules`. Nothing is installed.
- Favicons: the demo icons are third-party logos and are not committed; `build-app.mjs` copies them into `app/fav/` from the shared cache
  `tools/store-shots/fav/` (filled from `tools/css-baseline/fav/` or downloaded on first use, a placeholder square if offline).
- `peek.mjs <name> [n t0 t1]` and `strip.mjs <name> [n from to out]` are debug helpers (they write `out/work/peek-<name>.png` and `out/final/sheet-<name>.png`).
- `app/`, `out/`: generated, gitignored.

## Harness quirks (so they are not rediscovered)

- With `deviceScaleFactor != 1` headless Chrome re-hovers (after layout changes) at pointer / dpr, so a wrong element gets
  :hover. The page therefore runs at dpr 1 and `page.screenshot({clip: {scale: 1.6}})` re-rasterises crisply.
- The Chrome build is used (monitor map in the window card, shortcuts list); its `chrome-extension://.../_favicon/` urls
  cannot load on a web page, so a MutationObserver rewrites them to `/fav/<host>.png`.
- Escape: the first press only closes an open hover card (StatsLayer), so the clips press it twice.
- Ctrl+Delete in a search box with text deletes a word: the clip presses Tab first (focus to the list), as the code intends.
- Hover cards are hidden (`.stats-card`) in the clips that are about something else; `info` shows them and hides them only
  while the pointer travels (`clip-moving`).
- The header's idle clear (TabManager.hoverIcon, `setTimeout(..., 15000)`) runs on wall-clock time, which the frame-by-frame
  recording stretches, so it fired at a random frame ("Tip:" line popping up). Every clip switches that one timeout off
  (`noHeaderTimeout`) and starts with a mouseover on the blank header (`headerIdle`, no "Tip:" line). In `keys` the same
  mouseover after each Esc stands in for the idle clear: in the popup itself Esc clears the selection but leaves "Selected N
  tabs" in the header until the pointer moves or 15 s pass.
- `keys`: the last Esc is followed by a script blur of the focused button (in the real popup Esc there closes the popup).
  The bottom-bar buttons come last in the Tab order (after every window's buttons), so Tab from the list reaches the header,
  then the first window's buttons.
- `encode.mjs` merges `out/final/sizes.json`: encoding some clips keeps the others' entries.
- Downloads (Export Settings) go to `out/work/dl/`, nothing lands in the user's Downloads.
- `out/work/<name>/frames` (PNG, ~120 MB) can be deleted after encoding; `npm run clips` recreates them.
