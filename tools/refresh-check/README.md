# refresh-check: what the open popup does when something happens in the browser

```sh
node build.mjs                                          # build/chrome
npm run refresh:check                                   # against budget.json, ~2 min
node tools/refresh-check/check.mjs --only title,load --runs 1
node tools/refresh-check/check.mjs --windows 10 --tabs 100          # 1000 tabs
node tools/refresh-check/check.mjs --layout blocks --json refresh.json
node tools/refresh-check/check.mjs --ext some/other/build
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
toolbar button's real popup. Then one thing happens at a time, always in a background window (the
popup closes when another window takes the focus):

| scenario | what happens |
|---|---|
| `idle` | nothing |
| `title` | a tab changes its title |
| `favicon` | a tab changes its icon |
| `soundStart`, `soundStop` | a tab starts playing sound; the sound ends |
| `mute` | a tab is muted |
| `load` | a tab loads another page |
| `pin` | a tab is pinned |
| `activate` | another tab becomes the active one of its window |
| `move` | a tab moves to the end of its window |
| `sleep` | a tab is discarded |
| `open`, `close` | a tab opens in the background; it closes |
| `openWindow`, `closeWindow` | a window with 10 tabs opens; it closes |

Each scenario waits 1.5 s for the popup to settle (`--settle`), runs `--runs` times (3), and the
table shows the median:

| column | meaning |
|---|---|
| events | tab and window events that reached the popup (listed by name and changed fields under the table) |
| refreshes | times the popup read every window and tab again (`windows.getAll`) |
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

A headless browser may not report sound (no audio device): `soundStart` and `soundStop` are then
listed as not checked. `--headed` on a desktop reports them.

Flags: `--ext <dir>` (default `build/chrome`), `--windows/--tabs/--saved/--saved-tabs`,
`--layout list|blocks`, `--runs`, `--settle <ms>`, `--only <scenario>,...`, `--json <file>` (every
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

MacBook Pro M4 Max, headless Chrome 158, 222 open tabs and 200 saved tabs in the popup, List view,
median of 3 runs:

| scenario | events | refreshes | commits | tiles drawn | tiles changed | main ms |
|---|---|---|---|---|---|---|
| idle | 0 | 0 | 0 | 0 | 0 | 0 |
| title | 1 | 1 | 2 | 444 | 1 | 38 |
| favicon | 1 | 1 | 2 | 444 | 0 | 50 |
| mute | 1 | 1 | 2 | 444 | 1 | 73 |
| load | 4 | 1 | 3 | 488 | 1 | 50 |
| pin | 2 | 1 | 3 | 488 | 2 | 62 |
| activate | 1 | 1 | 2 | 444 | 2 | 50 |
| move | 1 | 1 | 3 | 488 | 43 | 41 |
| sleep | 5 | 1 | 4 | 489 | 1 | 54 |
| open | 5 | 2 | 7 | 982 | 1 | 79 |
| close | 1 | 1 | 3 | 489 | 0 | 33 |
| openWindow | 62 | 10 | 15 | 2956 | 10 | 190 |
| closeWindow | 11 | 3 | 5 | 1130 | 0 | 94 |

- Every event of every tab makes the popup read all windows again and render every tile and
  every card, the 200 saved tiles included, although one tile changed.
- It renders them twice per refresh: once when the event marks the list as out of date (still
  with the old tabs), once when the new tabs are in.
- Updates of one tab that come within 250 ms of each other share a refresh (`load`: 4 events, 1
  refresh). A new tab, a closed tab and a window event refresh at once, so a window opening with 10
  tabs costs 10 or more refreshes.
- A tab that starts or stops playing sound is one event and one full refresh, like a title change
  (seen with `--headed`; the headless browser did not report sound).
- Nothing happens while nothing happens.
