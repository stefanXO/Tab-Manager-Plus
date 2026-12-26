# refresh-check: what the open popup does when something happens in the browser

```sh
node build.mjs                                          # build/chrome
npm run refresh:check                                   # against budget.json, ~3 min
node tools/refresh-check/check.mjs --only title,load --runs 1
node tools/refresh-check/check.mjs --page tab           # the page in a tab of its own
node tools/refresh-check/check.mjs --windows 10 --tabs 100          # 1000 tabs
node tools/refresh-check/check.mjs --layout blocks --json refresh.json
node tools/refresh-check/check.mjs --ext some/other/build
CHROME_PATH=/path/to/msedge node tools/refresh-check/check.mjs      # Edge, Brave, any Chromium
node build.mjs --firefox && node tools/refresh-check/firefox.mjs    # Firefox, own tab only
```

Exits 1 when a count is over `--budget`, or when a scenario's event did not reach the popup
(2 when the build is missing). CI runs `npm run refresh:check` on every push and pull request
(`.github/workflows/open-speed.yml`).

`open-check` measures the popup opening and `perf-check` a mouse move over it. This one measures
the time in between: the popup is open and a tab somewhere changes.

## What it does

Starts its own Chrome for Testing (`~/.cache/puppeteer`, or `CHROME_PATH`) on a throwaway
profile, installs a copy of the build with `probe.js` as the first script of `popup.html` (the
extension itself never ships it), opens the windows and tabs (5 windows of 44 tabs, all asleep
but the active tab of each and one more), seeds 10 saved windows of 20 tabs, and opens the
toolbar button's real popup (`--page tab`: the same page in a tab of its own, in its own window,
which stays open whatever happens). Then one thing happens at a time, in a background window (the
popup closes when another window takes the focus):

| scenario | what happens |
|---|---|
| `idle` | nothing |
| `title` | a tab changes its title |
| `titleTicks` | a tab changes its title 20 times in 2 seconds (a timer, a blinking "(1) new message") |
| `favicon` | a tab changes its icon |
| `soundStart`, `soundPlays`, `soundStop` | a tab starts playing sound; it keeps playing; the sound ends |
| `mute` | a tab is muted |
| `load` | a tab loads another page |
| `pin` | a tab is pinned |
| `activate` | another tab becomes the active one of its window |
| `move` | a tab moves to the end of its window |
| `sleep` | a tab is discarded |
| `open`, `close` | a tab opens in the background; it closes |
| `openWindow`, `closeWindow` | a window with 10 tabs opens; it closes |
| `wakeMany`, `sleepMany` | 20 sleeping tabs load at once; 20 tabs are discarded at once |
| `busy` | for 10 seconds two tabs change their title every second (half a second apart) and two play sound |
| `dragOver` | a tab is dragged over 20 rows of the list and let go outside it |
| `dragDrop` | a tab is dragged 10 places down and dropped |
| `focus` | another window gets the focus (`--page tab` only) |

The drags are real ones, made the way `tools/drag-check` makes them (Chrome's own drag pipeline).

Each scenario waits 1.5 s for the popup to settle (`--settle`; some take longer, `busy` its 10 s), runs `--runs` times (3), and the
table shows the median:

| column | meaning |
|---|---|
| events | tab and window events that reached the popup (listed by name and changed fields under the table) |
| refreshes | times the popup read every window and tab again (`windows.getAll`) |
| 1st at ms | when the first of them started, counted from the action: how long the list stayed as it was |
| commits | React render passes |
| tiles drawn | tab tiles of open tabs whose `render` ran |
| passes | tiles drawn divided by the open tabs in the popup: 2 = every tile twice |
| cards, saved tiles, other | window cards, tiles of saved tabs, and every other component that rendered |
| tiles changed | tiles in which anything changed in the page afterwards (an attribute, a text, a child) |
| dom changes | changes to the page in all |
| layouts, restyles, main ms, script ms | the popup page's own counters (times depend on the machine) |

"tiles drawn" against "tiles changed" is the wasted work: tiles React rendered that came out the
same.

The gate uses `refreshes`, `commits` and `passes` only: counts, the same on a fast and a slow
machine for the same build, give or take how a burst of events falls into the popup's 250 ms
wait. `budget.json` holds the caps and what was measured.

The sound scenarios play a tone far too quiet to hear, and the browser is started unmuted so that it
calls the tab audible (the CI runner does too). Where a browser does not report it, `soundStart` and
`soundStop` are listed as not checked.

`scenarios.mjs` holds the scenarios and the table; `check.mjs` drives Chromium browsers
(`CHROME_PATH` picks one), `firefox.mjs` drives Firefox through the Marionette client of
`tools/firefox-check`. Firefox cannot hold the toolbar popup open from outside and has no drag a
script can make: there it is the own tab only, without the drag scenarios and without the layout and
main-thread columns.

Flags: `--ext <dir>` (default `build/chrome`), `--windows/--tabs/--saved/--saved-tabs`,
`--layout list|blocks`, `--page popup|tab`, `--runs`, `--settle <ms>`, `--only <scenario>,...`, `--json <file>` (every
run of every scenario, with the events, API calls and renders by component), `--budget <file>`,
`--headed`.

## How the probe counts renders

React keeps two copies of each component's fiber and swaps them when it works on the component;
a part of the tree it skips keeps the same objects. On every commit (the hook React DevTools
uses) the probe walks the tree, stops at every fiber that was already on screen after the commit
before, and counts the ones whose render ran (the flag React sets for DevTools). A component
whose `shouldComponentUpdate` says no is not counted. A tile is a component whose first element
has the class `tab`, a window card one with `window`.

## What it shows (2026-12-13)

First what it showed before anything was changed, then (at the end) what the first fix did.

MacBook Pro M4 Max, headless Chrome 158, the toolbar popup with 222 open tabs and 200 saved tabs,
List view, median of 3 runs:

| scenario | events | refreshes | 1st at ms | commits | tiles drawn | tiles changed | main ms |
|---|---|---|---|---|---|---|---|
| idle | 0 | 0 | | 0 | 0 | 0 | 1 |
| title | 1 | 1 | 277 | 2 | 444 | 1 | 39 |
| titleTicks | 20 | 1 | 2278 | 2 | 444 | 1 | 47 |
| favicon | 1 | 1 | 280 | 2 | 444 | 0 | 29 |
| soundStart | 1 | 1 | 405 | 3 | 444 | 1 | 113 |
| soundPlays | 0 | 0 | | 0 | 0 | 0 | 99 |
| soundStop | 1 | 1 | 2275 | 3 | 444 | 1 | 284 |
| mute | 1 | 1 | 273 | 2 | 444 | 1 | 82 |
| load | 4 | 1 | 302 | 3 | 488 | 1 | 56 |
| pin | 2 | 1 | 280 | 4 | 488 | 2 | 57 |
| activate | 1 | 1 | 288 | 2 | 444 | 2 | 50 |
| move | 1 | 1 | 285 | 4 | 488 | 43 | 52 |
| sleep | 5 | 1 | 337 | 4 | 489 | 1 | 53 |
| open | 5 | 2 | 31 | 6 | 937 | 1 | 85 |
| close | 1 | 1 | 20 | 3 | 489 | 0 | 33 |
| openWindow | 62 | 10 | 45 | 15 | 2956 | 10 | 195 |
| closeWindow | 11 | 3 | 24 | 5 | 1130 | 0 | 95 |
| wakeMany | 80 | 1 | 355 | 2 | 444 | 20 | 41 |
| sleepMany | 100 | 1 | 481 | 4 | 508 | 20 | 128 |
| busy (10 s) | 23 | 20 | 401 | 40 | 8880 | 4 | 836 |
| dragOver | 0 | 0 | | 22 | 799 | 4 | 121 |
| dragDrop | 1 | 2 | 342 | 26 | 1687 | 11 | 157 |

- Every event of every tab makes the popup read all windows again and render every tile and
  every card, the 200 saved tiles included, although one tile changed.
- It renders them twice per refresh: once when the event marks the list as out of date (still
  with the old tabs), once when the new tabs are in.
- Updates wait 250 ms for more to come, and every update starts the wait again. So a page load is
  4 events and 1 refresh, and 20 tabs loading at once are 80 events and 1 refresh; but a tab that
  keeps changing its title holds the refresh back until it stops (`titleTicks`: the list was 2.3 s
  behind), and with it every other tab's update. A new tab, a closed tab and a window event
  refresh at once: a window opening with 10 tabs costs 6 to 13 refreshes.
- A tab that starts or stops playing sound is one event and one full refresh, like a title change.
  For a few seconds after the start the page keeps recalculating styles (about 75 times in the
  first 1.5 s: 99 ms of main thread here, 634 ms on the Intel MacBook with 1002 tabs). Whether
  that stops differs from run to run: one run on the Mac had 10 recalculations in 6 s of playing,
  later ones there and the CI runner about 75 to 90 per 1.5 s for as long as it played. Not
  understood yet. `soundStart` waits 5 s so that `soundPlays` is not the start itself.
- A browser in use (`busy`: two titles ticking, two tabs playing) refreshes the list twice a
  second: in 10 s, 20 refreshes and 8880 tile renders for 4 tiles that changed, 0.84 s of main
  thread.
- A drag gets no browser event and still renders the whole list several times: carried over 20
  rows and let go, 22 commits and 799 tile renders; dropped 10 places down, 26 commits and 1687.
- Nothing happens while nothing happens.

The same on other machines and browsers (counts of the single-event scenarios were identical
everywhere; main-thread ms for a title change, a window of 10 tabs opening, a drag and drop):

| where | title | openWindow | dragDrop |
|---|---|---|---|
| M4 Max, Chrome 158, popup, 222 tabs | 39 | 195 | 157 |
| M4 Max, Chrome 158, own tab | 35 | 207 | 156 |
| M4 Max, Edge 159, popup | 47 | 208 | 156 |
| M4 Max, Chrome 158, popup, Blocks view | 34 | 152 | 92 |
| M4 Max, Chrome 158, popup, 1002 tabs | 130 | 491 | 330 |
| 2019 Intel i9, Chrome 159, popup, 222 tabs | 96 | 543 | 322 |
| 2019 Intel i9, Chrome 159, popup, 1002 tabs | 374 | 1430 | 823 |

Firefox 158 (M4 Max) and Firefox 162 (2019 Intel), own tab, 3 runs each: the same picture, one
refresh and every tile twice per event, and the same counts in both. Firefox sends more events (a
page load 6, 20 tabs waking 220) and two focus events per window switch, each with its own refresh.
Headless, it reported neither sound nor an icon change (the pages of its harness have no icon).

With 1002 tabs "tiles changed" reads 26 to 400 where one tile was touched. Likely the "active 3
minutes ago" bars of other tiles moving on with the clock at the next render (opening 1000 tabs
takes minutes); not confirmed.

### One render per refresh (2026-12-13)

A tab or window event no longer marks the list as out of date first (which rendered all of it,
still with the old tabs): it reads the windows and renders once. Events that come while the
windows are being read share one more read. Same Mac, same fixture, median of 3 runs:

| scenario | refreshes | commits | tiles drawn | script ms |
|---|---|---|---|---|
| title | 1 | 2 to 1 | 444 to 222 | 33 to 16 |
| load | 1 | 3 to 2 | 488 to 266 | 33 to 18 |
| open | 2 | 6 to 5 | 937 to 537 | 52 to 30 |
| openWindow | 10 to 4 | 15 to 6 | 2956 to 948 | 125 to 40 |
| wakeMany | 1 | 2 to 1 | 444 to 222 | 29 to 15 |
| busy (10 s) | 20 | 40 to 20 | 8880 to 4440 | 584 to 224 |
| dragOver | 0 | 22 to 21 | 799 | 32 to 28 |

A refresh still renders every tile, changed or not, and a drag's renders are untouched.

### No more than a second behind (2026-12-13)

Updates of a tab still wait 250 ms for more to come, but a run of them that does not stop no
longer holds the list back for good: the wait ends a second after its first update at the latest.
`titleTicks` (20 title changes in 2 s): the first refresh 1.1 s after the first change, where it
was 2.3 s, and 2 refreshes for 1. `budget.json` caps that time (`firstRefreshMs`), its one cap that
is not a count. Nothing else in the table moved.

