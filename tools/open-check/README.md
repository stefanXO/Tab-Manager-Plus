# open-check: what opening the real action popup costs

```sh
node build.mjs                                   # build/chrome
npm run open:check                               # widths 500 and 800 against budget.json, ~1 min
node tools/open-check/check.mjs --ext old=some/build --ext new=build/chrome --runs 6
node tools/open-check/check.mjs --windows 10 --tabs 100 --saved 30     # 1000 tabs
node tools/open-check/check.mjs --profile export.json                  # a real profile, see below
```

Exits 1 when a count of the first build is over `--budget` (2 when the build is missing). CI runs
`npm run open:check` on every push and pull request (`.github/workflows/open-speed.yml`).

## What it measures

Starts its own Chrome for Testing (`~/.cache/puppeteer`, or `CHROME_PATH`) on a throwaway profile,
installs a copy of the build with `probe.js` as the first script of `popup.html` (the extension
itself never ships it), opens the windows and tabs, seeds saved windows and settings, and opens the
toolbar button's real popup `--runs` times (the first is a cold start, reported apart; the table
shows the median of the others). Per open, over its first 3 seconds:

| from | metric |
|---|---|
| browser-wide trace | first contentful paint; layouts, **full layouts** (ones that redo 90%+ of the page), style recalcs, their time; long tasks; main-thread busy time; the service worker's busy time |
| probe | React commits (render passes); time to the full list; extension API calls by name (storage reads and writes, messages, tabs/windows queries); storage reads by the keys they ask for; resize events; frames and slow frames in the first second |

`--json` also holds, for every open, each call with its time (`callLog`) and the tab, window and
storage events that reached the page (`events`): what read which key when, and whether an event or
the popup itself made the list ask for the windows again.

Times depend on the machine; the gate uses counts only, which are the same on a fast and a slow
machine for the same build and fixture. `budget.json` holds the caps and the measured values.

Flags: `--ext <label>=<dir>` (repeatable; default `build/chrome`), `--windows/--tabs/--saved/--saved-tabs`
(the synthetic fixture; all tabs but the active one asleep unless `--awake`), `--width 500,800`
(popup widths, measured one after the other in the same browser), `--height`, `--layout list|blocks`,
`--runs`, `--profile <file>`, `--json <file>`, `--dump <file>` (the popup's layout and restyle events),
`--budget <file>`, `--headed`.

`--profile` takes an "everything" export (Options > Export): the same windows (minimized where they
were), tabs per window, sleeping tabs, saved windows and settings. Each tab opens
`http://<its host>/p/<n>`: the host stays (window names come from it), the path and query go, and
every host resolves to the local page server, so nothing reaches the network. Keep such exports
out of the repository.

## Why

Chrome lays an extension's action popup out at 25 px wide first, on every frame that changes
anything, opening included. A width media query in the popup's stylesheet is evaluated there too.
The narrow layouts' queries started at 100 px, which kept a popup wider than their range quiet, but
a popup inside it (the width setting at 540 px or less, or a wider popup that Chrome shows smaller
at browser zoom or high display scaling) switched them off and on again on every frame. Every switch
restyled and laid out the whole popup. With 220 tabs at 500 px wide, opening took twice as long as at
800 px: 15 to 17 full layouts instead of one, 6 long tasks, about 27 frames in the first second.
The narrow rules now hang off classes on `<html>` (`src/helpers/widthClasses.ts`, which ignores the
25 px pass); `tests/popupWidthQueries.test.ts` keeps max-width queries out of the stylesheet, and
`fullLayouts` in `budget.json` catches a comeback of any form.

Numbers of 2026-12-09 (MacBook Pro M4 Max, headless Chrome 158, median of 3 warm opens, 220 tabs,
List view):

| popup width 500 | before | after |
|---|---|---|
| full list shown | 334 ms | 136 ms |
| full layouts | 15-17 | 1 |
| style recalc time | 559 ms | 212 ms |
| layout time | 86 ms | 11 ms |
| long tasks | 6 | 1 |
| frames in the first second | 27 | 58 |
| worst frame | 217 ms | 33 ms |

## Reads per open

Every window card used to read its name and color from storage when it mounted (three reads per
window), and the list was refreshed three more times while the popup opened, each time with the
windows query and two more reads. Now the boot reads everything the first frame shows in one go
and follows `storage.onChanged` from there (`src/popup/liveStorage.ts`), and the cards get their
name and color as props. `storageReads` and `tabsWindowsCalls` in `budget.json` catch a comeback;
`tests/liveStorage.test.ts` keeps storage reads out of the cards.

Numbers of 2026-12-10 (MacBook Pro M4 Max, Chrome 158.0.8127.108 headless, median of 8 warm opens,
`--profile` on a real profile: 34 windows, 218 tabs, 23 saved windows with 315 tabs, List view,
popup 550 px wide; other test sessions were running on the machine, load average 3.5 to 4):

| per open | before | after |
|---|---|---|
| storage reads | 117 | 3 |
| `windows.getAll` | 4 | 1 |
| extension API calls | 135 | 15 |
| render passes | 9 | 7 |
| full list shown | 186 ms | 166 ms |
| first contentful paint | 133 ms | 135 ms |
| main thread busy | 592 ms | 614 ms |

The counts are the gain. The times are the same within what one run differs from the next on that
machine (the full list came at 165 to 203 ms on the unchanged build across five runs of the
harness): the reads were answered while the popup was busy rendering anyway.
