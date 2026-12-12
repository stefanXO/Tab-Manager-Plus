# Opera in the test harness

Opera is Chromium, so it loads the Chrome build (`build/chrome`) unchanged. The Chrome-based harnesses
(`tools/click-check`, `tools/drag-check`, `tools/open-check`, `tools/clips`) start the browser named by
`CHROME_PATH`, so Opera needs no code of its own: point `CHROME_PATH` at it.

Checked with Opera 142.0.6098.32 (Chromium 159, `OPR/142.0.0.0` in the user agent), Windows 11, headless.

## Getting a portable Opera (no system install)

Opera ships no zip. Its installer has a copy-only mode that writes the files into a folder you choose and
touches no registry, shortcut or default-browser setting:

```sh
# the version folders are at https://get.geo.opera.com/pub/opera/desktop/ ; check the .sha256sum next to the file
V=142.0.6098.32
curl -O https://get.geo.opera.com/pub/opera/desktop/$V/win/Opera_${V}_Setup_x64.exe
Opera_${V}_Setup_x64.exe --silent --installfolder=C:\tmp-work\browsers\opera --copyonly=1 --allusers=0 \
  --launchopera=0 --setdefaultbrowser=0 --desktopshortcut=0 --startmenushortcut=0 --quicklaunchshortcut=0 \
  --pintotaskbar=0 --import-browser-data=0
```

`C:\tmp-work\browsers\opera\opera.exe` is then the executable. Every harness run uses its own throwaway
`--user-data-dir`, never an Opera profile of yours.

`npm run check:opera` (`tools/browser-targets/opera-check.mjs`) finds that copy (or `CHROME_PATH`, or a normal Opera
install) and runs `click-check` and `drag-check` on it. `npm run check:opera -- --layouts blocks --only "saved tab -> open"`
limits them (all layouts take about 10 min in Opera). `open-check` is left out because it cannot work here.

## Running the harnesses

```sh
node build.mjs
export CHROME_PATH='C:\tmp-work\browsers\opera\opera.exe'      # PowerShell: $env:CHROME_PATH = '...'
node tools/click-check/check.mjs --layouts blocks              # 114 ok
node tools/drag-check/check.mjs --only "saved tab -> open"     # 13 passed in some runs, 7 failed in others
```

| harness | Opera 142, headless |
|---|---|
| `click-check` | 114 ok, 0 failed (Chrome for Testing 154: the same). Needed the two changes below |
| `drag-check` | flaky. `--only "saved tab -> open"` (13 checks): 13 of 13 in two runs, 7 failed in two others (a dropped saved tab missing from the open tab, 145 s against 85 s); Chrome for Testing 154: 13 of 13 each time. See below |
| `open-check` | does not work: see below |

## What differs from Chrome (found while running)

- **`chrome.windows.remove()` leaves a restored window open.** The call resolves without an error, the
  window stays. It happened for the window a saved-window restore creates (the worker names it and sets its
  colour); plain `windows.create()` windows close normally. `chrome.tabs.remove()` on its tabs closes it.
  `click-check` now does that as a second step when a window is still alive after `windows.remove()`
  (without it every restore clicked in the run was counted as a window opened by the next click: 63 false
  failures). I did not find out why, and did not check whether it is the harness or something in the
  extension's window handling; the window not closing only showed in the cleanup of the check.
- **A restore is slower.** The window appears first and its 14 tabs after, over seconds. `click-check` waits
  until the window and tab counts stop moving before it reads what a click did.
- **The toolbar popup closes itself within about 0.7 s of opening, headless.** `open-check` reads the popup
  after its settle time and gets "Attempted to use detached Frame"; a raw CDP session on the popup target
  still answers for the first moment, so the popup is there but short-lived. `open-check` is therefore not
  usable in headless Opera; not changed.
- Opera's start page, address-bar dropdown and wallpaper show up as extra `chrome://startpage/`,
  `chrome://address-bar-dropdown/` and `chrome://rich-wallpaper/` targets. Nothing the harnesses count.
- Extension page URLs are `chrome-extension://<id>/...` as in Chrome, and `installExtension` of the unpacked
  build gives the same dev id (`jajkejgbojkolgjiimaebpgenkgnejfe`).

## The full drag-check run

Started all at once it left 386 `opera.exe` processes behind (the PC warns at 40) and was stopped by hand with
26 ok and 14 failed. Those 14 were then re-run with `--only`, one Opera at a time: all pass on their own. Some
other checks matched by the same `--only` text failed once in one pass and passed in the next
(`small blocks: selected open tabs -> saved card` failed twice, then passed three times in a row;
`blocks: open tab -> open tab`, `vertical: saved tab -> open tab in another Tab Manager page`,
`action vertical: saved tab -> open tab` and a few more failed in one pass only). Chrome for Testing 154 passed
the same checks. So no Opera-only drag bug was found, but Opera is timing-flaky here: expect an occasional
failure that passes on a re-run (the subset above failed in 2 of 4 runs), and run subsets with `--only`, not the whole file. One full clean run was not
done. Kill leftovers with `Get-Process opera | Where Path -like '*browsers\opera*' | Stop-Process`.

## Not checked

Needs a visible Opera, which belongs on mbp-black (Opera for Mac has no portable form, so that needs an
install the maintainer must OK), not this PC:

- the sidebar (Opera's own sidebar takes width from the window and can change what a popup sizes to),
- the real popup size as Opera sizes it (the headless popup measured 693x525 at the default width; not
  compared with Chrome),
- keyboard shortcuts: the extension's commands (`chrome://extensions/shortcuts` is `opera://extensions/shortcuts`)
  against Opera's own, which differ from Chrome's,
- favicons (Opera serves them its own way; `chrome://favicon` is not checked here),
- "the icon vanishes in Opera": not seen. Opera keeps extensions out of the toolbar until they are pinned
  from its extension menu; this was not looked at since headless has no toolbar,
- blank favicons in Opera GX private mode: Opera GX was not installed or tried.
