# firefox-check: the Firefox pass, in a real Firefox

Automates the "Firefox pass" of `plans/sessions/TESTING.md` against `build/firefox`, plus smoke, search, keyboard,
Minimize inactive windows and an upgrade from 5.2.4. It starts its own Firefox with a fresh profile under `out/`
(never your profile, never Chrome) and loads the add-on as a temporary add-on.

```sh
node tools/firefox-check/run.mjs                 # builds build/firefox, runs everything, ~15 min
node tools/firefox-check/run.mjs --no-build --only F21,K0     # comma separated ids or words
node tools/firefox-check/run.mjs --skip-upgrade  # without the 5.2.4 download and upgrade
node tools/firefox-check/run.mjs --headless      # no desktop window: every check that needs a real drag is MANUAL
```

`FFCHECK_NORETRY=1` runs each check once (no second try on failure). `FFCHECK_PORT=<n>` moves the Marionette port off 2871, for two runs on one machine at a time. Real mouse input only goes to the Firefox the harness
started: a drag is refused when another process's window (your own Firefox included) is under any point of it.

Needs Firefox at `C:\Program Files\Mozilla Firefox\firefox.exe` (or `FIREFOX_PATH`), `gh` for the 5.2.4 download, Windows
(the drag part uses `user32`). **It moves the real mouse cursor for real OS drags: do not use the mouse while it runs.**

Output: `out/results.md` (table per checklist item, failures, flakiness, MANUAL list), `out/results.json`, a screenshot per check.
Exit code 1 if any check fails. A failing check is re-run once; "passed on the second try" is listed as flaky.

Files: `run.mjs` (runner), `checks.mjs` (the checks), `upgrade.mjs` (5.2.4 to 7.0.0), `lib.mjs` (Firefox, fixtures, page driver),
`marionette.mjs` (Marionette client; BiDi cannot screenshot or type into `moz-extension://` pages), `osmouse.mjs` (real mouse for drags),
`report.mjs` (writes `out/results.md` and `results.json`; an optional `notes.md` next to it is appended to the report).

## Other Gecko browsers (Waterfox)

The harness drives any Firefox-based browser through Marionette: point `FIREFOX_PATH` at the binary and set `BROWSER_LABEL`
(only used in the report heading). Nothing is installed; the profile is the throwaway one under `out/`.

npm scripts: `npm run check:firefox`, `npm run check:waterfox` (finds Waterfox through `WATERFOX_PATH`, then the usual install places; options after `--`, e.g. `-- --headless --skip-upgrade`) and `npm run check:waterfox:294` (the probe below). The long form:

```sh
# Waterfox on macOS: mount the dmg, copy the app to a work folder, detach (no install)
#   https://cdn.waterfox.com/waterfox/releases/<version>/Darwin_x86_64-aarch64/Waterfox%20<version>.dmg
FIREFOX_PATH=~/work/Waterfox.app/Contents/MacOS/waterfox BROWSER_LABEL=Waterfox   node tools/firefox-check/run.mjs --headless --skip-upgrade
```

Waterfox has no zip or portable build; the Windows download is an installer only (needs 7-Zip to unpack without installing).
The osmouse drag part is Windows only, so on macOS run with `--headless` and every drag check is MANUAL.
`results.md` names the browser, its Gecko version and the OS.

Run on 2026-12-11 (macOS 27, arm64, headless, Waterfox 6.7.10 = Gecko 153.9.0, build 7.1.0): 35 pass, 11 fail, 28 manual.
Stock Firefox 158.0.1 on the same Mac: 37 pass, 9 fail, 28 manual. The 9 are shared (F12, F16, F21, F22, F23; not analysed, probably macOS key and headless differences); Waterfox additionally fails F15b and F24 (the exported file stays a
`.json.part` in the download folder, both runs).

`repro294.mjs` is a small probe for issue #294 (right click in the own tab view moves to the tab): it logs the mouse events
the page gets for real right clicks and whether the browser moved focus. `FIREFOX_PATH=... node tools/firefox-check/repro294.mjs`.

`panel-probe.mjs` is a debugging tool for the real toolbar popup (the panel; most checks open `popup.html` as a tab, G07 opens
the panel). It logs every resize, scroll, focus and press around a click on a group's ⋯ button, and which event closed the menu,
in the panel and in a tab: `node tools/firefox-check/panel-probe.mjs --headless [--scales 1,1.25]`, output in `out/panel-probe.txt`.
Firefox fires `resize` in the panel after every change of the page, at the same size; a tab never does.
