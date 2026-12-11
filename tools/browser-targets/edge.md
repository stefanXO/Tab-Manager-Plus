# Microsoft Edge as a harness target

Edge is Chromium, so the Chrome harnesses (`css-baseline`, `click-check`,
`drag-check`, `open-check`, `perf-check`, `store-shots`, `clips`) run on it
unchanged: point `CHROME_PATH` at `msedge.exe`. Nothing in the repo changes and
CI stays on Chrome for Testing (Edge is not on the Linux runners).

```sh
# Windows, Edge Stable (Git Bash; PowerShell: $env:CHROME_PATH = '...')
export CHROME_PATH="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"

npm run build                                       # build/chrome, the unpacked build the checks install
node tools/css-baseline/shoot.mjs <outdir> --jobs 4  # visual run, ~45 s per 100 shots
node tools/click-check/check.mjs                     # smoke: real clicks, 396 checks
node tools/open-check/check.mjs                      # smoke: opens the real popup
node tools/drag-check/check.mjs                      # real drags and keys

npm run check:edge   # the three smoke checks in a row on the installed Edge (tools/browser-targets/edge-check.mjs)
```

Unset `CHROME_PATH` to go back to the pinned Chrome for Testing. `shoot.mjs`
prints the browser it launched (`chrome: Edg/158...`), check it before comparing.

## Profile and visibility

- `shoot.mjs` uses a fresh browser context per page and no profile.
- `click-check`, `drag-check`, `open-check` and `perf-check` start Edge headless
  with `--user-data-dir` in the OS temp folder (`tmp-<name>-...`) and install
  `build/chrome` into it with `browser.installExtension`. They never attach to a
  running Edge or Chrome, and do not touch Edge's real profile.

## Results on Edge 158.0.4370.61 (2026-12-11, SteelLegend)

| run | result |
| --- | --- |
|  | 396 ok, 0 failed |
|  | ok |
|  | 3 failed: . They fail the same on Chrome for Testing 154 on this machine today, with or without the Edge fix below, so they are not an Edge difference (open, see below). |
|  Edge vs Chrome for Testing 154, 920 shots | 568 differ at tolerance 0, 175 at , worst 321 px (0.07 %). Anti-aliasing of text from the newer engine; no layout shift. |

, ,  were not run on Edge.

## What behaves differently in Edge

- **Edge refuses to close its new tab page while it is the active tab**
  (). A restore creates an empty window, adds the
  saved tabs, then removes the empty tab. When the saved tabs are not the active
  one (restoring selected saved tabs), the removal failed and the restored window
  kept a stray  tab. Found by  (3  checks x 2 layouts). Retrying later did not help. Fixed in
   (): if the removal
  fails, make another tab of the window active and remove again. Chrome never
  reaches that path.
- The new tab page is  (already in the list in
  ).
- Edge 158 is four versions ahead of the pinned Chrome for Testing 154 and
  updates itself, so the text pixels differ from the pinned build. Compare Edge
  runs only against Edge runs (see , "Chrome version").

## Open

-   fails on Chrome for Testing as well on this
  machine (passed in an earlier run the same day): flaky or environment-bound,
  not investigated.
