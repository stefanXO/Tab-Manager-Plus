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
| `click-check` | 396 ok, 0 failed |
| `open-check` | ok |
| `drag-check` | 3 failed, all `keys *: Enter, saved tabs selected ...` (below); Chrome for Testing 154: 0 failed |
| `css-baseline` Edge vs Chrome for Testing 154, 920 shots | 568 differ at tolerance 0, 175 at `--tolerance 50`, worst 321 px (0.07 %). Anti-aliasing of text from the newer engine; no layout shift. |

`perf-check`, `store-shots`, `clips` were not run on Edge.

## What behaves differently in Edge

- **Edge refuses to remove its new tab page.** Restoring a saved window creates
  an empty window, adds the saved tabs, then removes the empty tab
  (`createWindowWithSessionTabs`, `src/service_worker/background/windows.ts`).
  In `drag-check`, Edge rejects that `tabs.remove` with `Cannot remove NTP tab.`
  and the restored window keeps an extra `edge://newtab/` tab after the saved
  ones. The same call succeeds in Chrome, and also succeeded in a bare probe
  (create window, create tabs, remove the first one), so the trigger is not
  understood yet. A real restore on Edge would show the stray tab: worth a
  follow-up fix (not part of this change).
- The new tab page is `edge://newtab/` (already in the list in
  `src/helpers/windows.ts`).
- Edge 158 is four versions ahead of the pinned Chrome for Testing 154 and
  updates itself, so the text pixels differ from the pinned build. Compare Edge
  runs only against Edge runs (record the baseline and the candidate on the same
  Edge build), as for any system Chrome (see `css-baseline/README.md`, "Chrome
  version").
