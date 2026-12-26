# Microsoft Edge as a harness target

Edge is Chromium, so the Chrome harnesses (`css-baseline`, `click-check`,
`drag-check`, `open-check`, `perf-check`, `store-shots`, `clips`) run on it
unchanged: point `CHROME_PATH` at `msedge.exe`. CI stays on Chrome for Testing
(Edge is not on the Linux runners).

```sh
# Windows, Edge Stable (Git Bash; PowerShell: $env:CHROME_PATH = '...')
export CHROME_PATH="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"

npm run build                                        # build/chrome, the unpacked build the checks install
node tools/css-baseline/shoot.mjs <outdir> --jobs 4  # visual run, ~45 s per 100 shots
node tools/click-check/check.mjs                     # smoke: real clicks, 396 checks
node tools/open-check/check.mjs                      # smoke: opens the real popup
node tools/drag-check/check.mjs                      # real drags and keys

npm run check:edge   # the three smoke checks and restore-active in a row on the installed Edge
                     # (tools/browser-targets/edge-check.mjs, finds msedge itself)
```

Unset `CHROME_PATH` to go back to the pinned Chrome for Testing. `shoot.mjs`
prints the browser it launched (`chrome: Edg/158...`); check it before comparing.

## Profile and visibility

- `shoot.mjs` uses a fresh browser context per page and no profile.
- `click-check`, `drag-check`, `open-check` and `perf-check` start Edge headless
  with `--user-data-dir` in the OS temp folder (`tmp-<name>-...`) and install
  `build/chrome` into it with `browser.installExtension`. They never attach to a
  running Edge or Chrome and do not touch Edge's real profile.

## Results on Edge 158.0.4370.61 (2026-12-11, SteelLegend)

| run | result |
| --- | --- |
| `click-check` | 396 ok, 0 failed |
| `open-check` | ok |
| `drag-check` | all 262 passed (also on Chrome for Testing 154) |
| `css-baseline`, Edge vs Chrome for Testing 154, 920 shots | 568 differ at tolerance 0, 175 at `--tolerance 50`, worst 321 px (0.07 %): text anti-aliasing of the newer engine, no layout shift. |

`perf-check`, `store-shots` and `clips` were not run on Edge.

## What behaves differently in Edge

- **Edge refuses to close its new tab page while it is the active tab**
  (`Cannot remove NTP tab.`). A restore creates an empty window, adds the saved
  tabs, then removes the empty tab. When the saved tabs are not the active one
  (restoring selected saved tabs), the removal failed and the restored window
  kept a stray `edge://newtab/` tab. Found by `drag-check` (the three
  `Enter, saved tabs selected ...` checks in both layouts). Retrying later did
  not help. Fixed in `closeEmptyTab` (`src/helpers/restoreActive.ts`, called
  from `src/service_worker/background/windows.ts`): if the removal fails, one
  tab of the window is made active and the removal is repeated. Chrome never
  reaches that path.
- **The refusal does not depend on which tab is active.** On Edge 159
  (2026-12-13, macOS, headless) the removal also failed when a saved tab had
  been created as the active one; it works once the extension has called
  `tabs.update(..., {active: true})` on a tab of the window. The first fix made
  the window's first tab active, so every restored window opened on its first
  tab. Now the tab the saved window had active is made active. When none was, or
  that tab cannot open, it is the tab after the new tab page, else the last
  one, which is what Chrome shows. Checked by `restore-active.mjs` in this
  folder, part of `npm run check:edge`: nine restores, same result on Edge
  159 and Chrome 154 (Windows, 2026-12-26).
- The new tab page is `edge://newtab/` (already in the list in
  `src/helpers/windows.ts`).
- Edge 158 is four versions ahead of the pinned Chrome for Testing 154 and
  updates itself, so text pixels differ from the pinned build. Compare Edge runs
  only against Edge runs (see `css-baseline/README.md`, "Chrome version").

## Fixed on the way

- `drag-check` `title * vertical` ("a click on a saved window title ..."): its
  last step clicked 3 px inside the card edge and expected the window to restore.
  Since #152 a click within 10 px of a tile does nothing (`TILE_MARGIN`,
  `src/popup/cardClick.ts`), and in the list view the tiles are 4 px from the
  edge, so the check failed on every browser. It now clicks the free spot of the
  card farthest from the tiles. Not an Edge difference; the test was stale.
