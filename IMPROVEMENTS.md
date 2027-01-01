# Tab Manager Plus — Improvement Roadmap

**7.0.0 and 7.1.0 shipped. 74 of 122 items are done.**

| **74** fixed | **43** open | **6** up next |
|:-:|:-:|:-:|
| 50 closed in 7.0.0, and 24 more in 7.1.0 (18 roadmap items, 6 review findings) | bugs, ideas and cleanups still on the list | the shortlist for the next release, [P0](#p0--shortlist-for-the-release-after-710) |

How it works: a code review on 2026-09-22 listed everything wrong with 6.0.0. On 2026-10-10, after the 7.0.0 release (Chrome Web Store 2026-10-09, Firefox Add-ons and GitHub 2026-10-10, PR #273), every item was checked again against `master` at `e246082`. Items keep their number and first wording, so old links work. Each open item says in plain words what is wrong, where it is now, and how to fix it; the original review text sits in a fold under it. Done items are one line each, folded away. Click any id, like [**1.6**](#i-1-6), to jump to its entry.

On 2026-12-10 the list was brought up to date with the pull requests merged for 7.1.0 (`master` at `0708340`), and 7.1.0 was released the same day. Finished items moved to **Done in 7.1.0** with their PR, and the limits those PRs name were added as new items. Open items that no PR touched keep their text and line numbers of 2026-10-10.

**Colours mean urgency**

| | Meaning |
|:-:|---|
| 🔴 | High. Users lose data or settings, or see the wrong thing. |
| 🟠 | Medium. A visible bug with a workaround. |
| 🟡 | Low. Hygiene, polish, rare cases. |
| 🔵 | An idea or a larger effort, not a bug. |
| 🟢 | Done in 7.0.0 or in 7.1.0. |
| ⚪ | Left as is, by decision. |

Each section has up to four groups: **Do next** (on the shortlist), **Open**, **Done in 7.1.0** and **Done in 7.0.0** (both folded).

| | Section | Done | Open | Changed | Items |
|:-:|---------|------|------|---------|-------|
| 🟢 | **7.0.0 release (2026-10-09/10)**: 32 roadmap items done (9 of them another way than proposed), 18 of 28 review findings fixed before the merge | **50** | — | 1 | see [7.0.0 — what shipped](#700--what-shipped) |
| 🟢 | **7.1.0 release (2026-12-10)**: 18 roadmap items done (3 of them another way than proposed), 6 review findings fixed | **24** | — | — | see [7.1.0 — what shipped](#710--what-shipped) |
| 🟠 | [P0 Shortlist for the release after 7.1.0](#p0--shortlist-for-the-release-after-710) | — | 6 | — | pointers only |
| | [P1 Remaining correctness bugs](#p1--remaining-correctness-bugs-small-low-risk) | 13 | 10 | 0 | 23 |
| | [P1b Findings of the PR #273 review](#p1b--findings-of-the-review-of-pr-273-2026-10-0910) | 24 | 0 | 3 left as is | 28 |
| | [P2 Tooling and build](#p2--tooling--build) | 11 | 5 | 0 | 16 |
| | [P3 Firefox notes](#p3--firefox-build-notes-informational) | 6 | 0 | 0 | 6 |
| | [P4 Modernization](#p4--modernization-larger-efforts) | 4 | 4 | 0 | 8 |
| | [P5 Salvaged from 5.3.0](#p5--salvaged-from-the-abandoned-530-branch) | 2 | 6 | 1 | 9 |
| | [P6 Found after the release](#p6--found-after-the-release-2026-10-0910) | 8 | 14 | — | 22 |
| | [P7 Milestone 7.1.0](#p7--milestone-710-2026-10-10) | 6 | 4 | — | 10 |
| | **Total** | **74** | **43** | 1, plus 3 left as is | **122** |

## 7.0.0 — what shipped

7.0.0 is PR #273: 364 commits on top of 6.0.0, with about 1,580 tests. Against this list it closed:

- **Correctness (P1)**: 10 of 21. Search rewritten as a parsed query (1.1, 1.16), keycode fix (1.2), one storage queue in the worker and no whole-storage writes from the popup (1.4, 1.5), hash update under the queue (1.9), listener cleanup on unmount (1.10), restore scrolls to the new window (1.18), one shared settings module (1.21), `rel="noopener"` on the external links (1.12).
- **Review of PR #273 (P1b)**: 18 of 28 findings fixed before the merge. One regression was caught and reverted.
- **Tooling (P2)**: 11 of 13. One esbuild config, lockfile, CI on Node 22 and 24, no committed `dist/`, minified release, modern `tsconfig`, a test suite, one version source, React types that match the runtime (2.8), and screenshot, drag and Firefox harnesses (2.13, built differently than proposed).
- **Firefox (P3)**: 6 of 6. Firefox builds as MV3 from this repo, and 7.0.0 is on AMO.
- **Modernization (P4)**: 4 of 8. React 19, no string refs, CSS tokens with OS dark mode, and a deterministic popup boot (4.8).
- **Salvaged ideas (P5)**: 1 of 9. Favicons that arrive after first paint (5.6).

Also in the release, though not on this list: saved windows (save, restore, drag between open and saved, Undo), search syntax (`t:`, `u:`, `s:`, `-`, quotes, regex, OR), keyboard cursor, System/Light/Dark themes, a new icon set, recent-tab highlighting, stats card, settings export and import, public-suffix window names, and the Firefox build. See `CHANGELOG.md`.

The worst 6.0.0 bugs were fixed in their own PRs before the 7.0.0 work:

- **PR #268** — window names and colors lost across restarts (`checkWindow` Map bracket-access bug and cleanup fixes). Merged.
- **PR #269** — MV3 service worker lifecycle. Merged. It added:
  - previous-tab shortcut history in `storage.session`
  - an hourly `chrome.alarms` cleanup that purges only entries without a window for over 24 h
  - stored window ids forgotten at browser start
  - all window bookkeeping serialized through one queue in the worker
  - synchronous listener registration
  - `windowAge` reconciled instead of wiped
  - awaited message handlers
- **PR #270** — non-destructive, re-entrant localStorage migration. Merged.
- **PR #271** — popup crash paths and an `onMessage` race. Merged.
- **PR #273** — 7.0.0: saved windows, search syntax, keyboard cursor, themes, icon set, Firefox MV3 build, tests and CI. Merged 2026-10-10.

<a id="710--what-is-in-it"></a>

## 7.1.0 — what shipped

7.1.0 was released on 2026-12-10: on GitHub (tag `7.1.0`) and on Firefox Add-ons that day, and it was in review at the Chrome Web Store at the time of writing (submitted 2026-12-10). There was no 7.0.1 release: its fixes are in 7.1.0 (PR #322). The release is 32 pull requests on top of 7.0.0, from #311 to #348, plus the release work itself (PRs #349 to #352). Against this list it closed:

- **Correctness (P1)**: 3 more, so 13 of 23. The tab limit counts the right window (1.3, PR #313), the favicon address is quoted and escaped in CSS (1.11, PR #317), and window names and colours come back to the right window after a restart (1.15, PRs #326, #338, #339, #340).
- **Review of PR #273 (P1b)**: all 5 findings that were still open, in PRs #318, #319, #323 and #325. One finding that had been left as it was turned out to be real at browser zoom and is fixed too (#19, PR #321).
- **Salvaged ideas (P5)**: 1 more, so 2 of 9. The window sort menu (5.1, PR #345), done another way than the 5.3.0 prototype.
- **Found after the release (P6)**: 8 of 22. The stale freshness bars and "Show all monitors" (6.1, 6.7, PR #325), the three drag fixes (6.2, 6.3, 6.4, PR #328), the slow narrow popup (6.8, PRs #335, #336), the test checklist order (6.6), and the storage reads of a popup open (6.19, PR #343, with a follow-up fix in PR #346).
- **Milestone 7.1.0 (P7)**: 6 of 10. The outline on the window a drag would land in (7.5, PR #333), the short badge above 999 tabs (7.9, PR #331), Firefox window names after a restart (7.10, with 1.15), a click that misses a tab no longer closes the popup (7.1, PR #344), and the Window order menu with six orders, of which five keep the windows in place (7.7, 7.8, PR #345, with follow-ups in PR #347).

Also in the release, though not on this list: the pop-out window (PR #322, and PR #348 for one name everywhere), a popup that fits at browser zoom and high display scaling (PR #321, issue #297), Popup Height down to 200 px (PR #334, issue #254), grey favicons for sleeping tabs (PR #311), Space selects every open tab again (PR #314, issue #295), List view for new installs (PR #315), switches for the tab card and the window card (PR #316, issues #296 and #306), favicons in incognito windows (PR #317, issue #308), a tab limit that no longer pulls restored windows apart and number fields that ignore the mouse wheel (PR #313), names for sites on cloud hosting (PR #323), build-time default settings from `defaults.local.json` (PR #332, issue #285), an opening-speed check in CI (PR #335), a first build that no longer fails with EPERM on Windows (PR #341), and a changelog page that opens once for everyone who updates from 7.0.x (PR #349). See `CHANGELOG.md`. Two of these have no changelog line because users do not see them: the build fix, and the storage reads of PR #343, which cut the counts but not the measured opening time.

Tried and not merged: the journal for deletes that are pending when Tab Manager closes (PR #330, see [**6.5**](#i-6-5)), three redraws of the toolbar icon for 16 and 32 px (PRs #324, #327, #329), and an outside fix for the zoom layout that PR #321 replaced (PR #304).

The 7.1.0 work also left known limits behind. They are new items here: [**1.22**](#i-1-22), [**1.23**](#i-1-23), [**2.14**](#i-2-14) to [**2.16**](#i-2-16), [**6.15**](#i-6-15) to [**6.18**](#i-6-18), [**6.20**](#i-6-20) to [**6.22**](#i-6-22). What comes next is in P0, right below.

---

<a id="p0--next-release-701-shortlist"></a>
<a id="p0--shortlist-the-rest-of-710-then-the-next-release"></a>

## P0 — Shortlist for the release after 7.1.0

> [!WARNING]
> **Six things to do first.** 7.1.0 is out, so this is the list for the next release. Click the id at the end of a line to jump to its full entry.

1. In Firefox, a saved window deleted right before Tab Manager closes can stay stored. A first fix (PR #330) was dropped. [**6.5**](#i-6-5)
2. Popup `sendMessage` calls without a catch log "Receiving end does not exist". [**1.6**](#i-1-6)
3. The options break out of their box at small widths. [**7.3**](#i-7-3)
4. Two windows with exactly the same tabs can swap names after a restart. [**1.22**](#i-1-22)
5. Font size and weight options. Not started; planned for this release. [**7.6**](#i-7-6)
6. The hand checks that are still missing after the release: the real toolbar popup, the Firefox sidebar, Windows and Linux. [**6.15**](#i-6-15)

Three review findings stay as they are unless a user runs into them: [#1](#r-1), [#10](#r-10), [#11](#r-11). The maintainer decided this on release day. The fourth one of that day, [#19](#r-19), is fixed in 7.1.0.

## P1 — Remaining correctness bugs (small, low-risk)

> [!TIP]
> **7.0.0:** 🟢 10 done · **7.1.0:** 🟢 3 more · 10 open (of 23). The search rewrite, the shared settings module, the storage queue, listener cleanup and the restore scroll closed the ones with user-visible effects. 7.1.0 adds the tab limit, the favicon address and the window names after a restart, and leaves two known limits of the new window matching (1.22, 1.23). What is left besides is worker hygiene (catches, logging, the hash) and small popup races.

### Do next (shortlist)

| | Item | What is wrong | Where | Fix |
|:-:|---|---|---|---|
| 🟡 | <a id="i-1-6"></a>**1.6** Popup messages can fail with no catch | When the popup is closed, `runtime.sendMessage` fails with "Receiving end does not exist". The worker side is fixed; the popup side is not. | `TabManager.tsx:1889,1902,2326` and more | add `.catch(() => {})` or a small `sendMessageSafe` helper. |
| 🟡 | <a id="i-1-22"></a>**1.22** Two windows with exactly the same tabs can swap names after a restart | A limit PR #326 left: windows with the same fingerprint are paired in a fixed order, so two identical windows can get each other's name and colour. When only one of the twins has a name, it goes to the one the browser restores first. In Firefox the optional `sessions` permission solves it (PR #339); Chrome has nothing that tells a restored window apart. The 7.1.0 changelog says so. | `matchOrphans` in `src/helpers/windows.ts:275` | to try: break the tie of exact twins by the stored place and size of the window (`windowSketches`, PR #340), as the overlap match already does. |

<details><summary>Full locations and original findings for these 2 items</summary>

#### 1.6 · Popup messages can fail with no catch

- **Where:** fire-and-forget without a catch: `TabManager.tsx:1889,1902,2326`, `TabOptions.tsx:428,668,695,946,947`. Awaited with no catch around the call: `TabManager.tsx:1930,1933,2482,2484`, `WindowOptions.tsx:134,154`
- **Fix:** add `.catch(() => {})` or a small `sendMessageSafe` helper.

<details><summary>Original finding (2026-09-22)</summary>

- **Issue:** ~13 fire-and-forget `runtime.sendMessage` calls without `.catch()` — "Receiving end does not exist" rejections whenever the popup is closed (very common for background window renames)
- **Where:** `background/actions.ts:104,119`, `background/tracking.ts:105`, `Window.tsx:605,607,718,740`, `Tab.tsx:154,159`, `TabManager.tsx` (several)
- **Impact / suggested fix:** Append `.catch(() => {})` or a small `sendMessageSafe` helper
- **Status (2026-10-10):** **Open** for the popup. The worker side is done (PR #269; `notifyRefresh` in `actions.ts` has the `.catch`). Now 23 popup call sites: wrapped are `src/popup/messaging.ts:15` (`sendAndWait`, try/catch and timeout) and `TabOptions.tsx:642`; fire-and-forget without a catch: `TabManager.tsx:1709,1724,2144`, `TabOptions.tsx:608,612,862,863`; awaited without a catch in the same function: `TabManager.tsx:991,1160,1752,1755,2300,2302,2709,2786`, `WindowOptions.tsx:99,119`, `Session.tsx:322`
- **Status (2026-12-10):** **Open**, checked against `master` at `2e84564`. No 7.1.0 PR took it. The calls added since are caught (`open_popout` at `TabManager.tsx:1752`, the restore, move and open-saved-tabs calls); the fire-and-forget ones are now at `TabManager.tsx:1889,1902,2326` and `TabOptions.tsx:428,668,695,946,947`, and `WindowOptions.tsx:134,154` and `TabManager.tsx:1930,1933,2482,2484` await with no catch around the call

</details>

#### 1.22 · Two windows with exactly the same tabs can swap names after a restart

- **Where:** `matchOrphans` in `src/helpers/windows.ts:275` (pairs entries and windows with the same fingerprint in the order old id, new id); tested as "the known limit" in `tests/windowIdentity.test.ts`
- **Fix:** to try: break the tie of exact twins by the stored place and size of the window (`windowSketches`, PR #340), as the overlap match already does. Source: PR #326, "Not tested", and the 7.1.0 changelog.

</details>

### Open

| | Item | What is wrong | Where | Fix |
|:-:|---|---|---|---|
| 🟡 | <a id="i-1-7"></a>**1.7** Empty catch blocks hide every error | Three empty `catch (e) {}` blocks in the window listeners swallow all errors. | `background/windows.ts:355,365,377` (the third is in `windowRemoved`) | log with `console.error`. |
| 🟡 | <a id="i-1-8"></a>**1.8** `createWindowWithTabs` changes its input and fails on an empty list | It calls `tabs.shift()` on the list it gets, and it crashes on `firstTab.pinned` when the list is empty. | `windows.ts:28-36` | guard empty input and work on a copy. |
| 🟡 | <a id="i-1-13"></a>**1.13** `openPopup` can race the popup's own load | The popup URL is put back right after `openPopup()` resolves, which is at show time, not at close. `openPopup` also needs a user gesture and Chrome 127+. One part is fixed in 7.1.0 (PR #322): a `try`/`finally` puts the icon's normal popup back when `openPopup` throws, so the icon no longer stays stuck on the popup. | `src/service_worker/ui/open.ts:24-31` (`openPopup`, then `setupPopup()` in `finally`) | reset the popup URL from the popup itself, or after a delay. |
| 🟡 | <a id="i-1-14"></a>**1.14** The search tip flickers while you type | `getTip()` calls `Math.random()` on every render. | `TabManager.tsx:776` (`getTip()` is defined at 2810) | pick the tip once in the constructor. |
| 🟡 | <a id="i-1-17"></a>**1.17** Error logging is copied and repeated | Some code logs the same error two or three times, and there is no shared error helper. | `background/tabs.ts:54-55` (double), `background/windows.ts:146-148,157-159` (triple) | one shared error helper. The `Session.tsx` and `Window.tsx` cases are gone. |
| 🟡 | <a id="i-1-19"></a>**1.19** The last half second before a window closes is not hashed | `checkWindowDebounced` drops the last 500 ms of tab changes before a window close or browser quit, so the stored hash can be stale on restart. The log noise part was fixed in PR #269. | `tabs.ts:201` and more | cancel the window's pending timer in `windowRemoved`; on `tabs.onRemoved` with `isWindowClosing`, flush the hash at once (the window is still queryable on Chrome; verify Firefox). |
| 🟡 | <a id="i-1-20"></a>**1.20** Renaming an open window sends a message on every key | Since PR #269 the popup also waits for the full round trip each time (two storage reads, `windows.get`, hash write, `refresh_windows` broadcast). Saved windows are already debounced at 300 ms. | `src/popup/views/WindowOptions.tsx:99-100` (the debounce is at `:96`, only `if (this.props.session)`) | debounce the message (~300 ms) or send it on blur or Enter; keep the local state update immediate. |
| 🟡 | <a id="i-1-23"></a>**1.23** A window that shares half its tabs with a closed one takes its name | Given up on purpose by the overlap match of PR #340: a new window filled with at least half the tabs of a window closed within the last week takes that window's name and colour, and two named windows whose tabs changed a lot can end up with swapped names. The bar (90, 75, 60 and 50 % shared tabs after 20 s, 1 min and 3 min) is a first choice, not measured on real sessions. A window that is moved and then left alone until the browser quits keeps its older stored place. | `overlapBar` and `OVERLAP_STEPS` in `src/helpers/windows.ts:175-182` and more | accepted in 7.1.0. Tune the numbers when reports from real sessions come in, and run a real Chrome restart with changed tabs (only Firefox and unit tests had one). |

<details><summary>Full locations and original findings for these 8 items</summary>

#### 1.7 · Empty catch blocks hide every error

- **Where:** `background/windows.ts:355,365,377` (the third is in `windowRemoved`)
- **Fix:** log with `console.error`.

<details><summary>Original finding (2026-09-22)</summary>

- **Issue:** Three empty `catch (e) {}` blocks swallow every error in the window listeners
- **Where:** `background/windows.ts:261,271,283`
- **Impact / suggested fix:** Log with `console.error`
- **Status (2026-10-10):** **Open**. Now `windows.ts:355,365,377` (the third is in `windowRemoved`)

</details>

#### 1.8 · `createWindowWithTabs` changes its input and fails on an empty list

- **Where:** `windows.ts:28-36`
- **Fix:** guard empty input and work on a copy.

<details><summary>Original finding (2026-09-22)</summary>

- **Issue:** `createWindowWithTabs` mutates its input (`tabs.shift()`) and crashes on an empty array (`firstTab.pinned`)
- **Where:** `background/windows.ts:21-29`
- **Impact / suggested fix:** Guard empty input; operate on a copy
- **Status (2026-10-10):** **Open**. Now `windows.ts:28-36`

</details>

#### 1.13 · `openPopup` can race the popup's own load

- **Where:** `src/service_worker/ui/open.ts:24-31` (`openPopup`, then `setupPopup()` in `finally`)
- **Fix:** reset the popup URL from the popup itself, or after a delay.

<details><summary>Original finding (2026-09-22)</summary>

- **Issue:** `openPopup` race: `setPopup("") ` immediately after `openPopup()` resolves (which is at *show*, not close) can race the popup's own load; `openPopup` also needs a user gesture and Chrome 127+, with no `.catch`
- **Where:** `src/service_worker/ui/open.ts:12-21`
- **Impact / suggested fix:** Reset the popup URL from the popup itself (or on a delay), catch failures
- **Status (2026-10-10):** **Open**. `open.ts:17-19` has the same shape; a throw from `openPopup` leaves the popup URL set
- **Status (2026-12-10):** **Open**, half. PR #322 wrapped the call: `openPopup` (`open.ts:24-31`) now runs `setupPopup()` in a `finally`, so a throw no longer leaves the popup URL set. The reset still runs when `openPopup()` resolves, at show time

</details>

#### 1.14 · The search tip flickers while you type

- **Where:** `TabManager.tsx:776` (`getTip()` is defined at 2810)
- **Fix:** pick the tip once in the constructor.

<details><summary>Original finding (2026-09-22)</summary>

- **Issue:** Search placeholder tip calls `getTip()` → `Math.random()` on every render, so the tip flickers while typing
- **Where:** `src/popup/views/TabManager.tsx:464,1897-1910`
- **Impact / suggested fix:** Pick the tip once in the constructor
- **Status (2026-10-10):** **Open**. Now `TabManager.tsx:776` calls `getTip()` (defined at 2810) in `render`

</details>

#### 1.17 · Error logging is copied and repeated

- **Where:** `background/tabs.ts:54-55` (double), `background/windows.ts:146-148,157-159` (triple)
- **Fix:** one shared error helper. The `Session.tsx` and `Window.tsx` cases are gone.

<details><summary>Original finding (2026-09-22)</summary>

- **Issue:** `Session.close`/`Window.save` log `value` from a `.catch`-ed await that is `undefined` on error; triple-logging (`console.error(e); console.log(e); console.log(e.message)`) is copy-pasted ~5×
- **Where:** `Session.tsx:178-183`, `Window.tsx`, `background/windows.ts`
- **Impact / suggested fix:** Consolidate into one error helper
- **Status (2026-10-10):** **Open** for the worker. The `Session.tsx` and `Window.tsx` cases are gone, but the double logging remains at `background/tabs.ts:54-55` and the triple at `background/windows.ts:146-148,157-159`; there is no shared error helper

</details>

#### 1.19 · The last half second before a window closes is not hashed

- **Where:** `tabs.ts:201` (`checkTabRemove` returns on `isWindowClosing`), `windows.ts:372` (`windowRemoved` never clears `checkWindowTimers`, `tabs.ts:178`)
- **Fix:** cancel the window's pending timer in `windowRemoved`; on `tabs.onRemoved` with `isWindowClosing`, flush the hash at once (the window is still queryable on Chrome; verify Firefox).

<details><summary>Original finding (2026-09-22)</summary>

- **Issue:** `checkWindowDebounced` (PR #268) can fire after its window closed (`windows.get` rejects, logged as noise) and drops the last <500ms of tab changes before a window close or browser quit, so that window's stored hash can be stale on restart
- **Where:** `background/tabs.ts`
- **Impact / suggested fix:** Cancel the window's pending timer in `windowRemoved`; on `tabs.onRemoved` with `isWindowClosing` flush the hash immediately instead of skipping (the window is still queryable at that point on Chrome; verify Firefox)
- **Status (2026-10-10):** **Open**, half. The noise part was fixed in PR #269 (a closed window is caught and ignored in `checkWindow`). The last <500 ms before a close is still not hashed: `checkTabRemove` (`tabs.ts:201`) returns on `isWindowClosing`, and `windowRemoved` (`windows.ts:372`) never clears `checkWindowTimers` (`tabs.ts:178`)

</details>

#### 1.20 · Renaming an open window sends a message on every key

- **Where:** `src/popup/views/WindowOptions.tsx:99-100` (the debounce is at `:96`, only `if (this.props.session)`)
- **Fix:** debounce the message (~300 ms) or send it on blur or Enter; keep the local state update immediate.

<details><summary>Original finding (2026-09-22)</summary>

- **Issue:** `WindowOptions.changeName` sends `set_window_name` on every keystroke, and since PR #269 the popup awaits the full round trip (two storage reads, `windows.get`, hash write, `refresh_windows` broadcast) per key
- **Where:** `src/popup/views/WindowOptions.tsx:73-79`
- **Impact / suggested fix:** Debounce the message (~300 ms) or send it on blur/Enter; keep the local state update immediate
- **Status (2026-10-10):** **Open** for open windows. Saved windows are debounced at 300 ms (`WindowOptions.tsx:96`, only `if (this.props.session)`); the open-window path (`:99-100`) still sends `set_window_name` per keystroke

</details>

#### 1.23 · A window that shares half its tabs with a closed one takes its name

- **Where:** `overlapBar` and `OVERLAP_STEPS` in `src/helpers/windows.ts:175-182`, `sketchOverlap` and `boundsScore` (`:140,162`), `ORPHAN_MAX_AGE` (a week) in `src/service_worker/background/tracking.ts:19`
- **Fix:** accepted in 7.1.0. Tune the numbers when reports from real sessions come in, and run a real Chrome restart with changed tabs (only Firefox and unit tests had one). Source: PR #340, "What this gives up" and "Limits of the check".

</details>

### Done in 7.1.0

<details><summary>3 items</summary>

- <a id="i-1-3"></a>🟢 **1.3** The tab limit checked the wrong window. PR #313: the limit counts the tabs of the window the new tab opened in (`tabs.query({windowId})`, `src/service_worker/background/tabs.ts:178`). The same PR stops the limit from pulling restored windows apart.
- <a id="i-1-11"></a>🟢 **1.11** A tab icon address went into CSS without quotes. PR #317 (review commit `4e82a48`): `favIconStyle` (`Tab.tsx:397`) sets the address through `cssUrl()` (`src/popup/cssUrl.ts`), quoted and escaped.
- <a id="i-1-15"></a>🟢 **1.15** A restored window could get another window's name or colour. PR #326: a fingerprint of tab count and SHA-256 replaces the 32-bit fold, and `matchOrphans` (`src/helpers/windows.ts`) hands a name only to a free window with the same fingerprint. PR #340 adds a match by shared tabs for windows whose tabs changed, and keeps a waiting name for a week. PRs #338 and #339 are the Firefox part (see 7.10). Leftover: exact twins can still swap names (1.22), and the overlap match can pick a look-alike (1.23).

</details>

### Done in 7.0.0

<details><summary>10 items</summary>

- <a id="i-1-1"></a>🟢 **1.1** Search term started as `undefined`. Search was rewritten as `parseQuery`/`matchTab` in `src/popup/search.ts`; there is no concatenated search string any more.
- <a id="i-1-2"></a>🟢 **1.2** Bracket and quote keys never focused the search box. `checkKey` in `TabManager.tsx` uses `e.keyCode <= 222`.
- <a id="i-1-4"></a>🟢 **1.4** Storage write races on window data. Worker side by `serialized()` in `src/helpers/storage.ts` (one queue, not per key; PR #269); popup side by 1.5, the popup writes none of these keys any more.
- <a id="i-1-5"></a>🟢 **1.5** The popup wrote all of storage when saving settings. `readSettings` in `src/helpers/settings.ts` reads only the setting keys and writes back only the missing ones.
- <a id="i-1-9"></a>🟢 **1.9** Hash update for a just-closed window. The hash update runs inside `setWindowName`/`setWindowColor` under the queue, and `handleMessages` catches a rejection (PR #269).
- <a id="i-1-10"></a>🟢 **1.10** Listener leak on remount. Handlers are class fields, removed in `componentWillUnmount` (`TabManager.tsx`).
- <a id="i-1-12"></a>🟢 **1.12** External links without `rel`. Done another way: the six links are now one `link()` helper (`TabOptions.tsx:535`) with `rel="noopener"`; `noreferrer` is not set.
- <a id="i-1-16"></a>🟢 **1.16** Incremental search used the wrong subset. `lastSearchLen` is gone; `src/popup/search.ts` matches every tab against the parsed query.
- <a id="i-1-18"></a>🟢 **1.18** Restore scrolled to a window that does not exist. `createWindowWithSessionTabs` (`windows.ts`) returns the new window id and `Session.tsx` scrolls to it.
- <a id="i-1-21"></a>🟢 **1.21** Setting defaults restated at every read site. `src/helpers/settings.ts` (`Settings`, `SETTING_DEFAULTS`, `readSettings`, `getSetting`/`saveSetting`, `Layout`/`LAYOUT`) is used by worker and popup. Leftover: the storage key `"filter-tabs"` (`settings.ts:45`) still maps to the state field `filterTabs` (`TabManager.tsx:228,270`).

</details>

## P1b — Findings of the review of PR #273 (2026-10-09/10)

> [!TIP]
> **7.0.0:** 🟢 18 of 28 fixed before the merge · **7.1.0:** 🟢 6 more · 0 open · 3 left by decision · 1 regression found and reverted (#24).

A code review of the 7.0.0 branch (two passes, 9 reviewers and 3 verifiers) found 28 things: 0 blockers, 4 high, 5 medium, 19 low. The full text with steps to reproduce and fixes is in `REVIEW-7_0_0.md` on the branch `review-7_0_0-findings`. Numbers are the review's. 18 were fixed before the merge. The 5 that were planned for 7.0.1 are fixed in 7.1.0, and so is one of the 4 that had been left as they were. Nothing is open.

**Left as they are, unless a user runs into them**

| | Finding | What it is |
|:-:|---|---|
| ⚪ | <a id="r-1"></a>**#1** by decision | the debug export strips only `user:password@`; query strings and fragments stay. The file is for bug reports, not for import. A query-stripping version was tried and reverted in `9c6178c`. |
| ⚪ | <a id="r-10"></a>**#10** by decision | dropping a pinned tab among unpinned ones shows "moves", but the browser clamps it (`dropReasons.ts`). |
| ⚪ | <a id="r-11"></a>**#11** by decision | every `xn--` label is decoded, including whole-script confusables that Chrome keeps as punycode (`punycode.ts:4-5`). |

<details><summary>6 fixed in 7.1.0</summary>

- <a id="r-2"></a>🟢 **#2** Importing a saved-windows file replaced a stored saved window with the same id. PR #318: such a window now comes in under a new id, next to the stored one; a window with the same tabs is still left out as already there. Done another way than the rule proposed (skip when the stored one is newer). Not tried through the options screen in a browser.
- <a id="r-3"></a>🟢 **#3** Sites under seven country domains were named "COM". PR #323: `scripts/psl.mjs` keeps the bare wildcard rules (`*.np`, `*.jm`, `*.mm`, `*.pg`, `*.ck`, `*.er`, `*.fk`), `publicSuffix()` in `windowName.ts` matches them, and `psl.ts` is regenerated.
- <a id="r-7"></a>🟢 **#7** A drag from outside the app moved the current selection. PR #319: open windows and tabs take only Tab Manager's own tab drags (`isTabDrag` in `src/popup/dragPayload.ts`), and a drop without readable data never falls back on the selection. A foreign drag was not driven in a browser (see 6.15).
- <a id="r-18"></a>🟢 **#18** A failed option save showed no notice. PR #325: option saves go through `OptionWrites` (`src/popup/optionWrites.ts`); a refused save shows the red notice and the option goes back to the stored value.
- <a id="r-19"></a>🟢 **#19** Fixed frame parts took the requested width when the viewport was narrower. Left by decision on release day, because the premise had never been seen. It then showed up at browser zoom and high display scaling (issue #297). PR #321: `frameWidth` in `src/helpers/popup_size.ts` follows the viewport where the browser shows the popup narrower than the setting.
- <a id="r-26"></a>🟢 **#26** Focus fell to the page body when a focused notice went away. PR #325: `Notice` reports on unmount whether it held the focus (`noticeHadFocus` in `notices.ts`), and the list focuses its root again.

</details>

<details><summary>18 fixed before the merge</summary>

- #4 Enter and Space on the three native buttons (`buttonKeys.ts` `nativeButtonKeyDown`)
- #5 prefix-only query selected every tab
- #6 dragged tabs in click order (`openMovePlan.ts` `shownOrder`)
- #8 punycode RangeError
- #9 negative match count
- #12 bidi controls in names
- #13 saved window without a date
- #14 number settings stored as text
- #15 popup size clamp
- #16 `importSessions` without `reader.onerror`
- #17 visibilitychange flush in own-tab mode
- #20 prefers-reduced-motion (`css/motion.css:203`)
- #21 text contrast 4.5:1
- #22 `key.pem` not ignored
- #23 AMO text on monitors
- #24 debug export round trip overwrote saved windows (regression of the #1 attempt, gone with the revert)
- #25 created date fell back to now
- #27 ZWJ stripped from names
- #28 `.mcp.json` not ignored

Copilot's four review rounds on #273 (9 inline comments) were resolved. The two it called "previously missed" are 1.15 and P6.1.

</details>

## P2 — Tooling & build

> [!TIP]
> **7.0.0:** 🟢 11 done · 5 open (of 16). The build chain is rebuilt: one esbuild config, lockfile, CI on two Node versions, no committed `dist/`, minified release, modern `tsconfig`, a test suite of about 1,580 tests, one version source, and screenshot, drag and Firefox harnesses. Left: `package.json` leftovers and BOMs. The 7.1.0 work added an opening-speed check in CI (PR #335) and build-time defaults (PR #332), a guarded clean of the output folders (PR #341), and three small follow-ups (2.14, 2.15, 2.16).

### Open

| | Item | What is wrong | Where | Fix |
|:-:|---|---|---|---|
| 🟡 | <a id="i-2-9"></a>**2.9** Leftovers in `package.json` | `webextension-polyfill` ships in the runtime bundle but is listed as a devDependency. `"main": "index.js"` points at a file that does not exist. The license is fixed (now `MPL-2.0`), and `crx3` is now used by `scripts/package.mjs` to build the `.crx`. | `package.json` (`"main"` at `package.json:5`) | move `webextension-polyfill` to the right group and remove the `"main"` line. |
| 🟡 | <a id="i-2-12"></a>**2.12** Stray BOMs and an unused `outDir` | 20 of the 133 files under `src/`, plus `tsconfig.json`, start with a BOM (`src/types/ICommand.ts` and `src/service_worker/ui/open.ts` among them). | `tsconfig.json:4` and more | strip the BOMs and gitignore `ts-built/`. |
| 🟡 | <a id="i-2-14"></a>**2.14** `npm run watch` does not see `defaults.local.json` | The build-time defaults file (PR #332) is read once when the build starts, so a running watcher keeps the old defaults until it is restarted. The "By default: ..." notes in the options also still name the built-in defaults, not the ones of the file. | `scripts/bundle.mjs:62-68` (the `build-defaults` plugin), `scripts/buildDefaults.mjs`; the restart is documented in `CONTRIBUTING.md:68` | return the file as a watched file from the plugin, so esbuild rebuilds when it changes. |
| 🟡 | <a id="i-2-15"></a>**2.15** The store screenshots still show Block view first | New installs start in List view since PR #315, but the store screenshots still open with Block view. | `tools/store-shots` (`npm run store:shots`) | shoot them again with List view first, for the next store upload (the 7.1.0 upload of 2026-12-10 changed the store texts only, PR #351). |
| 🟡 | <a id="i-2-16"></a>**2.16** One tool still removes and recreates its output folder | PR #341 moved the build scripts and four tools to a guarded helper that empties a folder and never removes it. `tools/css-baseline/build-app.mjs` still removes its `app/` folder and creates it again, the way `build.mjs` did when it failed with EPERM on Windows. One `shoot` run on the PR's test machine exited 1 with an error that was not captured; this is one possible cause, not shown. The other delete sites under `tools/` (a fixed `app/` or `out/` next to the script, a temporary browser profile) were also left. | `tools/css-baseline/build-app.mjs`; the helper is `scripts/outputDir.mjs` | to try: empty `app/` through the helper as well. |

<details><summary>Full locations and original findings for these 5 items</summary>

#### 2.9 · Leftovers in `package.json`

- **Where:** `package.json` (`"main"` at `package.json:5`)
- **Fix:** move `webextension-polyfill` to the right group and remove the `"main"` line.

<details><summary>Original finding (2026-09-22)</summary>

- **Issue:** `webextension-polyfill` is a devDependency but ships in the runtime bundle; `crx3` appears unused by any tracked script; `"main": "index.js"` points at a nonexistent file; `"license": "ISC"` contradicts `LICENSE.md` (MPL-2.0)
- **Where:** `package.json`
- **Impact / suggested fix:** Reclassify/remove/fix
- **Status (2026-10-10):** **Open**, except the license (now `MPL-2.0`) and `crx3`, which `scripts/package.mjs` now uses to build the `.crx`. `webextension-polyfill` is still a devDependency and `"main": "index.js"` (`package.json:5`) is still there

</details>

#### 2.12 · Stray BOMs and an unused `outDir`

- **Where:** `tsconfig.json:4` (`outDir: ts-built` is still set and not in `.gitignore`; `noEmit` is on, so the folder is never created)
- **Fix:** strip the BOMs and gitignore `ts-built/`.

<details><summary>Original finding (2026-09-22)</summary>

- **Issue:** Mixed BOMs (`tsconfig.json`, `src/popup/views/index.ts`, `src/service_worker/ui/open.ts`); `outDir: ts-built` is never used and not gitignored
- **Where:** —
- **Impact / suggested fix:** Strip BOMs, gitignore `ts-built/`
- **Status (2026-10-10):** **Open**: 20 of the 133 files under `src/` plus `tsconfig.json` start with a BOM (`src/types/ICommand.ts` and `src/service_worker/ui/open.ts` among them); `outDir: ts-built` (`tsconfig.json:4`) is still set and not in `.gitignore` (`noEmit` is on, so the folder is never created)

</details>

#### 2.14 · `npm run watch` does not see `defaults.local.json`

- **Where:** `scripts/bundle.mjs:62-68` (the `build-defaults` plugin), `scripts/buildDefaults.mjs`; the restart is documented in `CONTRIBUTING.md:68`; the notes are in `src/popup/views/TabOptions.tsx` (`notes={["By default: ..."]}`)
- **Fix:** return the file as a watched file from the plugin, so esbuild rebuilds when it changes. Source: PR #332, "Not checked".

#### 2.15 · The store screenshots still show Block view first

- **Where:** `tools/store-shots` (`npm run store:shots`)
- **Fix:** shoot them again with List view first, for the next store upload (the 7.1.0 upload of 2026-12-10 changed the store texts only, PR #351). Source: PR #315, "Not done".

#### 2.16 · One tool still removes and recreates its output folder

- **Where:** `tools/css-baseline/build-app.mjs` (its `app/` folder); the helper is `scripts/outputDir.mjs` (`emptyToolDir`)
- **Fix:** to try: empty `app/` through the helper as well. Source: PR #341, "The tools" and "Not changed". Also not tested there: macOS, and a directory symbolic link on Windows.

</details>

### Done in 7.0.0

<details><summary>11 items</summary>

- <a id="i-2-1"></a>🟢 **2.1** `watch.mjs` was broken. `watch.mjs` is removed; `build.mjs` (including `--watch`) uses the shared `scripts/bundle.mjs`.
- <a id="i-2-2"></a>🟢 **2.2** No lockfile. `package-lock.json` is tracked and no longer ignored.
- <a id="i-2-3"></a>🟢 **2.3** No CI. `.github/workflows/build.yml` runs `npm ci`, the version and changelog checks, `npm test`, both builds and `web-ext lint` on Node 22 and 24.
- <a id="i-2-4"></a>🟢 **2.4** Stale committed `dist/`. `dist/` is gitignored and not tracked; builds go to `build/chrome` and `build/firefox`.
- <a id="i-2-5"></a>🟢 **2.5** No minification, full source maps shipped. `scripts/bundle.mjs` sets `minify: !dev` and `sourcemap: dev`.
- <a id="i-2-6"></a>🟢 **2.6** Weak `tsconfig.json`. It has `module: ESNext`, `moduleResolution: Bundler`, `isolatedModules`, `esModuleInterop` and `strict: true`; `strictNullChecks` and `noImplicitAny` are still switched off (see 4.5).
- <a id="i-2-7"></a>🟢 **2.7** Abandoned `react-jsx` package. Not in `package.json`.
- <a id="i-2-8"></a>🟢 **2.8** React types did not match the React runtime. Done another way: React is now 19 and `react`, `react-dom`, `@types/react`, `@types/react-dom` are all `^19.3.0`, so the mismatch is gone.
- <a id="i-2-10"></a>🟢 **2.10** No tests. `npm test` runs `node --test "tests/**/*.test.ts"` (83 files in `tests/`, about 1,580 tests, no vitest) and CI runs it.
- <a id="i-2-11"></a>🟢 **2.11** Version hardcoded in five places. `package.json` is the source; `scripts/sync-version.mjs` copies it to `manifest.json`, `readme.md` and `changelog.html`, `npm run check-version` runs in CI, and the Firefox manifest is an overlay that takes the version from the base.
- <a id="i-2-13"></a>🟢 **2.13** No visual checks. Done another way: built with `puppeteer-core` instead of Playwright, under `tools/`: `npm run css:baseline` and `css:compare` (pixel diff against stored baselines, 894 shots), `store:shots`, `clips`, `perf:check`, plus `tools/drag-check` (real CDP drags, 212 checks) and `tools/firefox-check` (real Firefox through Marionette, 78 checks). None of them runs in CI, and there is no `npm run screenshots`.

</details>

## P3 — Firefox build notes (informational)

> [!TIP]
> **7.0.0:** 🟢 6 done (of 6). The whole section is closed: Firefox is built from this repo as MV3 and 7.0.0 is on AMO.

Firefox ships as MV3 from this repo since 7.0.0. `manifest.firefox.json` is an overlay merged onto `manifest.json` by `scripts/manifest.mjs`, `npm run build:firefox` emits `build/firefox`, and `npm run release` writes the zip and an unsigned `.xpi`. 7.0.0 is on AMO (addon 2593012, auto-approved 2026-10-10). Most of the notes below were written for the old MV2 build and no longer apply.

### Done in 7.0.0

<details><summary>6 items</summary>

- <a id="i-3-1"></a>🟢 **3.1** Firefox manifest pointed at files that do not exist (`vendor/babel-polyfill.js`, `dist/background.js`). Done another way: the file is now `manifest.firefox.json`, an overlay with `background.scripts: ["dist/service_worker/service_worker.js"]` and no `vendor/` reference; the build lives in this repo.
- <a id="i-3-2"></a>🟢 **3.2** `browser.action` is `undefined` on Firefox MV2. Done another way: Firefox builds are MV3 (`strict_min_version` 140), where `browser.action` exists; the code still calls `browser.action` directly and no shim was added.
- <a id="i-3-3"></a>🟢 **3.3** Context-menu items used the wrong context for Firefox MV2. Done another way: `"action"` is the valid context on Firefox MV3.
- <a id="i-3-4"></a>🟢 **3.4** No `gecko.id` and no way to grant `system.display`. Done another way: `manifest.firefox.json` now has `gecko.id`, `strict_min_version` and `data_collection_permissions`. `system.display` is deliberately removed (`optional_permissions: null`); on Firefox the code skips the permission (`IS_FIREFOX` branches in `windows.ts` and `TabManager.tsx`).
- <a id="i-3-5"></a>🟢 **3.5** MV2 is deprecated on AMO. Firefox runs as MV3 with `background.scripts` and `action` (`manifest.firefox.json`).
- <a id="i-3-6"></a>🟢 **3.6** PR #269 changes on Firefox MV2. Done another way: Firefox is no longer MV2, and `alarms` is in the Firefox permissions list. The 7.0.0 Firefox harness run (72 pass, 6 fail, none Firefox-only; see P6) covered saved windows, search, keys and the 5.2.4 to 7.0.0 upgrade, not the PR #269 restart paths.

</details>

## P4 — Modernization (larger efforts)

> [!TIP]
> **7.0.0:** 🟢 4 done · 4 open (of 8). React 19, no string refs, CSS tokens with OS dark mode and a deterministic boot are in. The `TabManager` split, immutable state, strict TypeScript and the dead-code sweep remain.

### Open

| | Item | What is wrong | Where | Fix |
|:-:|---|---|---|---|
| 🔵 | <a id="i-4-2"></a>**4.2** Break up `TabManager` by concern | `TabManager.tsx` has grown to 2,867 lines. Steps 2, 3 and 5 exist (`popup/duplicates.ts`, `popup/search.ts`, `helpers/settings.ts`), with small pure helpers such as `arrowWalk.ts`, `selectionKeys.ts`, `openMovePlan.ts`, `dragPayload.ts`, `pendingDelete.ts`. Steps 1, 4, 6, 7 and 8 do not exist. | `src/popup/views/TabManager.tsx` (no `browserEvents.ts`, `tabActions.ts`, `selection.ts` or `keyboard.ts` yet) | keep it a class component and move logic into plain modules, in the eight steps listed in the original below. Target about 400 lines. |
| 🔵 | <a id="i-4-3"></a>**4.3** State is changed in place | `hiddenTabs` is still mutated in place. Calls to `forceUpdate(` are down from 29 to 12 (`TabManager.tsx` 6, `Tab.tsx` 4, `StatsLayer.tsx` 1, `Window.tsx` 1). | `TabManager.tsx:1666,1862,1874,1927,2001,2004,2062` | replace collections through `setState(prev => …)`, so `PureComponent` or `memo` can work. |
| 🔵 | <a id="i-4-5"></a>**4.5** TypeScript is not fully strict | `strict` is on, but two key checks are off. Messages use one loose `ICommand` type. `helpers/utils.ts` is still untyped in places. The `createWindowWithSessionTabs` reduce-and-cast was not re-checked. | `tsconfig.json:42-44`, `src/types/ICommand.ts:5`, `helpers/utils.ts` | turn on `strictNullChecks` and `noImplicitAny`; make `ICommand` a discriminated union. |
| 🟡 | <a id="i-4-7"></a>**4.7** Dead code is left | `TabOptionsFirefox`, the dead `#root` block and `Session.maximize` are gone, and `TabManager.tsx` has 0 `console.log`s. Still there: 22 `console.log`s elsewhere in `src/`, and no `drop: ['console']` in `scripts/bundle.mjs`. Also unused but shipped in `images/`: `patron.png`, `donate.gif`, `get-the-addon.png`, `webstore.png`. | `getLocalStorageStringMap` and more | remove them, drop the unused images, and add esbuild `drop: ['console']` for release. |

<details><summary>Full locations and original findings for these 4 items</summary>

#### 4.2 · Break up `TabManager` by concern

- **Where:** `src/popup/views/TabManager.tsx` (no `browserEvents.ts`, `tabActions.ts`, `selection.ts` or `keyboard.ts` yet)
- **Fix:** keep it a class component and move logic into plain modules, in the eight steps listed in the original below. Target about 400 lines.

<details><summary>Original finding (2026-09-22)</summary>

- **Effort:** Break up `TabManager` by concern, not by component
- **Notes:** `TabManager.tsx` is ~1,560 lines on `7_0_0` (`render` 250, `checkKey` 249, `selectTo` 133, `search` 126, `loadStorage` 78); the same `<Window>` element is written twice for minimized/normal passes; the tab-walk loop in `checkKey` is pasted 4×. Keep it a class component and move logic into plain modules, each step independent, in this order: (1) `popup/browserEvents.ts`, `subscribe({fast, slow, message, storage})` returning an unsubscribe, mount/unmount become two lines; (2) `popup/duplicates.ts`, `getDuplicates(tabs)` is already pure; (3) `popup/search.ts`, `parseQuery` / `matchTab` / `searchTabs(tabs, query)` returning the hidden ids, pure, fixes 1.16 by construction, first candidate for vitest (2.10); (4) `popup/tabActions.ts`, typed wrappers `closeTabs` / `discardTabs` / `moveToWindow` / `openInNewWindow` / `focusTab` around `sendMessage<ICommand>`, so `deleteTabs` / `discardTabs` / `addWindow` / `pinTabs` / `drop` / `dropWindow` shrink to selection + call; (5) settings, see 1.21; (6) `popup/selection.ts`, a `Selection` class over the Set with `toggle`, `range` (today `selectTo`), `tabs(tabsbyid)`, `clear`, replacing the in-place mutation of `state.selection` (feeds 4.3); (7) `popup/keyboard.ts`, `checkKey` as a key → action table, the handler becomes a dispatch, the 4× tab-walk collapses, and the B4 cursor model lives here; (8) last, `render` split into `Toolbar`, `HoverHeader`, `WindowList` function components fed by props/context. Target: `TabManager` ≈ 400 lines (state, lifecycle, `update()`, the actions object, render composition). Not planned: hooks rewrite, a state library, or splitting the context into several providers; no gain at this size
- **Status (2026-10-10):** **Open**. `TabManager.tsx` has grown to 2,867 lines. Steps 2, 3 and 5 exist (`popup/duplicates.ts`, `popup/search.ts`, `helpers/settings.ts`), along with small pure helpers such as `arrowWalk.ts`, `selectionKeys.ts`, `openMovePlan.ts`, `dragPayload.ts`, `pendingDelete.ts`. Steps 1, 4, 6, 7 and 8 do not exist (no `browserEvents.ts`, `tabActions.ts`, `selection.ts` or `keyboard.ts`)

</details>

#### 4.3 · State is changed in place

- **Where:** `TabManager.tsx:1666,1862,1874,1927,2001,2004,2062`
- **Fix:** replace collections through `setState(prev => …)`, so `PureComponent` or `memo` can work.

<details><summary>Original finding (2026-09-22)</summary>

- **Effort:** Immutable state
- **Notes:** `selection`/`hiddenTabs`/`tabsbyid`/`windowsbyid` are mutated in place, papered over by 29 `forceUpdate()` calls and per-tab `setState` storms in `search`/`highlightDuplicates`; replacing collections via `setState(prev => …)` enables `PureComponent`/`memo` and removes whole classes of re-render bugs
- **Status (2026-10-10):** **Open**. `hiddenTabs` is still mutated in place (`TabManager.tsx:1666,1862,1874,1927,2001,2004,2062`). `forceUpdate(` calls are down from 29 to 12 (`TabManager.tsx` 6, `Tab.tsx` 4, `StatsLayer.tsx` 1, `Window.tsx` 1)

</details>

#### 4.5 · TypeScript is not fully strict

- **Where:** `tsconfig.json:42-44`, `src/types/ICommand.ts:5`, `helpers/utils.ts`
- **Fix:** turn on `strictNullChecks` and `noImplicitAny`; make `ICommand` a discriminated union.

<details><summary>Original finding (2026-09-22)</summary>

- **Effort:** `strict` TypeScript
- **Notes:** Most handlers and all of `helpers/utils.ts` are implicitly `any`; the whitelist-`reduce`-then-cast in `createWindowWithSessionTabs` launders untrusted persisted data into typed APIs; convert `ICommand` to a discriminated union so the message layer is checked
- **Status (2026-10-10):** **Open**. `tsconfig.json:42-44` has `strict: true` but `strictNullChecks: false` and `noImplicitAny: false`; `ICommand` (`src/types/ICommand.ts:5`) is still one interface with `command: string` and optional fields; `helpers/utils.ts` is still untyped in places. The `createWindowWithSessionTabs` reduce-and-cast was not re-checked

</details>

#### 4.7 · Dead code is left

- **Where:** `getLocalStorageStringMap` (`helpers/storage.ts:22`), `removeLocalStorage` (`:47`), `isInViewport` (`helpers/utils.ts:30`), each used only by its own test
- **Fix:** remove them, drop the unused images, and add esbuild `drop: ['console']` for release.

<details><summary>Original finding (2026-09-22)</summary>

- **Effort:** Dead code sweep
- **Notes:** `TabOptionsFirefox.jsx` (400 lines, unreferenced, doesn't compile — kept for now at the maintainer's request pending the Firefox build review), `popup.tsx:49-60` dead `#root` block, `Session.maximize` commented-out body, unused helpers (`getLocalStorageStringMap`, `removeLocalStorage`, `isInViewport`), ~37 `console.log`s in `TabManager.tsx` (esbuild `drop: ['console']` for release)
- **Status (2026-10-10):** **Open**, partly. `TabOptionsFirefox`, the dead `#root` block and `Session.maximize` are gone, and `TabManager.tsx` has 0 `console.log`s. Still there: `getLocalStorageStringMap` (`helpers/storage.ts:22`), `removeLocalStorage` (`:47`), `isInViewport` (`helpers/utils.ts:30`), each referenced only by its own test; 22 `console.log`s elsewhere in `src/`; no `drop: ['console']` in `scripts/bundle.mjs`. Also unused but shipped in `images/`: `patron.png`, `donate.gif`, `get-the-addon.png`, `webstore.png`

</details>

</details>

### Done in 7.0.0

<details><summary>4 items</summary>

- <a id="i-4-1"></a>🟢 **4.1** React 16 to 19. React 19.3, `createRoot` in `src/popup/popup.tsx`.
- <a id="i-4-4"></a>🟢 **4.4** String refs and ref reach-ins. No string refs remain (all refs are `createRef` objects or callbacks) and `dirtyWindow` / `runTabUpdate` no longer exist.
- <a id="i-4-6"></a>🟢 **4.6** CSS custom properties and OS dark mode. Tokens in `css/base/tokens.css` (about 500 `var(--` uses); `css/themes/dark.css` redefines them under `html[data-theme="dark"]`; `src/helpers/theme.ts` follows the OS live through `matchMedia("(prefers-color-scheme: dark)")` (System / Light / Dark). `popup.css` is now a 65-line entry and `css/` has 14 `!important`s. Leftover: `css/fun.css` still exists and nothing references it (delete it; planned as "Phase B2" of the scale work together with the last `!important`s).
- <a id="i-4-8"></a>🟢 **4.8** Popup boot. Done another way: `loadApp()` is called once behind a `booting` guard, with settings, windows and the own-tab check fetched in parallel (`popup/boot.ts`). It retries only after a failed boot, up to 10 times with growing delays; `window.loaded` is gone.

</details>

## P5 — Salvaged from the abandoned "5.3.0" branch

> [!TIP]
> **7.0.0:** 🟢 1 done · **7.1.0:** 🟢 1 more · 1 to redo · 6 open (of 9). Favicons after first paint shipped in 7.0.0, and the window sort menu shipped in 7.1.0 (5.1, PR #345). The rest are feature ideas.

Before the 6.0.0 TypeScript rewrite, an uncommitted "5.3.0" working tree on the old JSX codebase (September 2024) prototyped a first MV3 port plus several features that never shipped. The MV3 port, storage migration, favicon API, AND/OR search, single-tab session restore, name-popup keyboard handling and dark-mode fixes all landed in 6.0.0 in better form. The items below are the parts that did **not** make it into 6.x. They are specs to reimplement in TypeScript, not code to copy. The prototype had bugs, noted per item.

### Open

| | Item | What is wrong | Where | Fix |
|:-:|---|---|---|---|
| 🔵 | <a id="i-5-2"></a>**5.2** Ctrl/Cmd keyboard shortcuts | Only two exist: `Ctrl`/`Cmd`+`Delete` and `+Backspace` close the selected tabs, and `Ctrl`/`Cmd`+`Z` undoes the last notice. The letter and number shortcuts do not. 7.0.0 added a keyboard cursor instead (arrows move, Space selects, Enter switches). | `src/popup/selectionKeys.ts:124` and more | add the shortcuts (layouts, duplicates, hide, discard, options, pin, sort menu, close) before the type-to-search branch. Check `Ctrl+D` and `Ctrl+H` on Firefox. |
| 🔵 | <a id="i-5-3"></a>**5.3** Shortcut hints in tooltips | There are no bracketed hints in the tooltips yet. The hover card of each action button now has a help text, which is where the hint would go. | `title=` strings in `TabManager.render()` (`src/popup/views/TabManager.tsx:448-541`) | once 5.2 exists, add the key in brackets (`[O]ptions`, `[S]ort Windows`, `[Del] Close selected tabs`, and so on). Do both in the same PR. |
| 🟡 | <a id="i-5-5"></a>**5.5** The drag favicon state is never shown | `Tab` tracks `dragFavIcon`, but nothing renders it. The drop marker is still the bare 2px `limiter` element. 7.0.0 added a drag image of the dragged tabs (a stack of tiles with a count) and a drop marker, so the ghost idea is half there. | `Tab.tsx:179` and more | finish the ghost, or delete the dead `dragFavIcon`/`dragFavicon` code. |
| 🟡 | <a id="i-5-7"></a>**5.7** Heavier text weight for selected tabs | Use `font-weight: 800` instead of `bold` for selected and highlighted tabs and for the info box. `font-weight: 800` is not used anywhere in `css/`. 7.0.0 changed the font to Noto Sans, so judge it again before changing. | `css/components/tab.css` (`.icon.highlighted`), `css/layout/frame.css` (`.infobox`) | a one-line CSS change, once the new font has been judged. |
| 🔵 | <a id="i-5-8"></a>**5.8** Automatic backups of saved windows | Export and import of saved windows and of settings exist, but nothing writes backups on a schedule. The only alarm is the hourly cleanup. It was listed for years in `changelog.html` as "planned for future versions" (removed there on 25 Sep 2026). Related: #161 (automatic session saving), #39 (restore error message), #53. | `src/popup/views/TabOptions.tsx` (export/import), `service_worker.ts:31` (hourly cleanup alarm) | on a schedule, write the `sessions` object to a rolling set of backups (downloads API, or an export the user can restore from the options page). |
| 🔵 | <a id="i-5-9"></a>**5.9** Font size and weight settings | No font settings exist in `helpers/settings.ts`, and `--tmp-font-size` is not in `css/` or `src/`. 7.0.0 shipped a `compact` switch (`settings.ts:36`), which is density, not text size or weight. Asked in #58 (with the Rows view), #197 (bigger titles), #99 (font options for dark mode). | `src/helpers/settings.ts`, `src/popup/views/TabOptions.tsx`, `css/popup.css` root tokens | two options-page settings, text size (small / normal / large) and text weight (normal / bold), applied as `--tmp-font-size` and `--tmp-font-weight` on the popup root. Keep tile grid metrics in `rem`. |
| 🔵 | <a id="i-5-4"></a>**5.4** Auto-title length cap (needs testing) | `Window.topEntries()` no longer exists. The automatic name is now built in `src/popup/windowName.ts` (public-suffix site names, up to 3 sites, then " & N more", compact form "+ N") with no character cap. Seen in 7.0.0: in the Rows view a long automatic name is cut by the fixed title column, so the "+ N" can disappear. | `src/popup/windowName.ts` | render the count as its own element. Re-test the 36-character cap (14 in `blocks`) against the new naming and the title trimming at `Window.tsx:138-160`. |

<details><summary>Full locations and original findings for these 7 items</summary>

#### 5.2 · Ctrl/Cmd keyboard shortcuts

- **Where:** `src/popup/selectionKeys.ts:124` (the two that exist); the rest goes in `checkKey`, `src/popup/views/TabManager.tsx:1050-1120`
- **Fix:** add the shortcuts (layouts, duplicates, hide, discard, options, pin, sort menu, close) before the type-to-search branch. Check `Ctrl+D` and `Ctrl+H` on Firefox.

<details><summary>Original finding (2026-09-22)</summary>

- **Feature / fix:** **Ctrl/Cmd keyboard shortcuts**
- **Spec:** With the popup focused, `Ctrl`/`Cmd` + key triggers the toolbar actions: `1`/`2`/`3`/`4` → horizontal / vertical / blocks / blocks-big layout, `D` highlight duplicates, `H` toggle hide-unmatched-tabs, `L` cycle layout, `M` discard selected tabs, `O` toggle options, `P` pin selected tabs, `S` toggle the sort menu (5.1), `Del`/`Backspace` close selected tabs (or the current tab). Handle in `checkKey` before the "any typed key focuses the search box" branch.
- **Where in 6.x:** `src/popup/views/TabManager.tsx:1050-1120` (`checkKey`); `changelayout(layout)` already accepts an explicit layout argument
- **Notes:** Needs testing on Firefox: the popup owns focus so most combos are safe, but `Ctrl+D` (bookmark) and `Ctrl+H` (history sidebar) may still reach the browser on some platforms — verify and remap if so
- **Status (2026-10-10):** **Open**, except two keys: `Ctrl`/`Cmd`+`Delete` and `+Backspace` close the selected tabs (`src/popup/selectionKeys.ts:124`) and `Ctrl`/`Cmd`+`Z` undoes the last notice. The letter and number shortcuts do not exist. 7.0.0 added a keyboard cursor instead (arrows move, Space selects, Enter switches)

</details>

#### 5.3 · Shortcut hints in tooltips

- **Where:** `title=` strings in `TabManager.render()` (`src/popup/views/TabManager.tsx:448-541`)
- **Fix:** once 5.2 exists, add the key in brackets (`[O]ptions`, `[S]ort Windows`, `[Del] Close selected tabs`, and so on). Do both in the same PR.

<details><summary>Original finding (2026-09-22)</summary>

- **Feature / fix:** **Shortcut hints in tooltips**
- **Spec:** Once 5.2 exists, annotate the toolbar tooltips with the key in brackets so the shortcuts are discoverable: `[O]ptions`, `[S]ort Windows`, `Change [L]ayout to … View`, `[Del] Close selected tabs`, `[M] Discard selected tabs … free [M]emory`, `[P]in selected tabs`, `[H]ide tabs that do not match search`, `[Enter] Move tabs to new window`, `Highlight [D]uplicates`.
- **Where in 6.x:** `title=` strings in `TabManager.render()` (`src/popup/views/TabManager.tsx:448-541`)
- **Notes:** Trivial once 5.2 lands; keep the two in the same PR
- **Status (2026-10-10):** **Open**: no bracketed hints in the tooltips. The hover card of each action button now has a help text, which is where the hint would go

</details>

#### 5.5 · The drag favicon state is never shown

- **Where:** `Tab.tsx:179` (`<div className="limiter" />`), `css/components/tab.css:285-311`; `dragFavIcon` is set at `Tab.tsx:31,258,313,325,340` and read by nothing
- **Fix:** finish the ghost, or delete the dead `dragFavIcon`/`dragFavicon` code.

<details><summary>Original finding (2026-09-22)</summary>

- **Feature / fix:** **Render the drag-favicon state**
- **Spec:** `Tab` already tracks `dragFavIcon` (set in `dragStart` from the dragged tab's favicon, updated in `dragOver`, cleared in `dragOut`/`drop` — `src/popup/views/Tab.tsx:13,170-232`) and `TabManager.dragFavicon()` shares it across tabs, but nothing renders it: the drop indicator is still the bare 2px `<div className="limiter" />` (`Tab.tsx:117`, `css/popup.css:508-533`). Prototype: render a left and a right (or top and bottom in vertical layout) drop-zone element per tab, sized like a tab (~2.5rem square), hidden by default and shown on the side matching `draggingOver`, with `background-image` set to the dragged favicon so the user sees a ghost of the tab at its future position.
- **Where in 6.x:** `Tab.tsx` render + `popup.css` limiter rules
- **Notes:** Either finish this or delete the dead `dragFavIcon`/`dragFavicon` plumbing. Prototype bug not to repeat: its horizontal `dragOver` compared `offsetX > clientWidth` (never true), so always use `clientWidth / 2` as 6.x does
- **Status (2026-10-10):** **Open**. Now `Tab.tsx:179` (`<div className="limiter" />`), CSS in `css/components/tab.css:285-311`; `dragFavIcon` is still set (`Tab.tsx:31,258,313,325,340`) and read by nothing. 7.0.0 added a drag image of the dragged tabs (a stack of tiles with a count) and a drop marker, so the ghost idea is half there; the dead state can go

</details>

#### 5.7 · Heavier text weight for selected tabs

- **Where:** `css/components/tab.css` (`.icon.highlighted`), `css/layout/frame.css` (`.infobox`)
- **Fix:** a one-line CSS change, once the new font has been judged.

<details><summary>Original finding (2026-09-22)</summary>

- **Feature / fix:** **Heavier selection weight**
- **Spec:** Use `font-weight: 800` instead of `bold` for selected and highlighted tabs (`.icon.selected`, `.icon.highlighted`) and for the info box, so selection reads more clearly at the 12px title size.
- **Where in 6.x:** `css/popup.css:226` (`.icon.highlighted`), `:671,727` (`.infobox`); `.icon.selected` has no weight rule today
- **Notes:** Cosmetic; one-line CSS change
- **Status (2026-10-10):** **Open**. Now `css/components/tab.css` (`.icon.highlighted`) and `css/layout/frame.css` (`.infobox`); `font-weight: 800` is not used anywhere in `css/`. 7.0.0 changed the font to Noto Sans, so judge it again before changing

</details>

#### 5.8 · Automatic backups of saved windows

- **Where:** `src/popup/views/TabOptions.tsx` (export/import), `service_worker.ts:31` (hourly cleanup alarm)
- **Fix:** on a schedule, write the `sessions` object to a rolling set of backups (downloads API, or an export the user can restore from the options page).

<details><summary>Original finding (2026-09-22)</summary>

- **Feature / fix:** **Auto-backups of saved sessions**
- **Spec:** Listed for years at the top of `changelog.html` as "planned for future versions" (removed from there on 25 Sep 2026). Periodically write the `sessions` object to a rolling set of backup files (downloads API, or an export the user can restore from the options page), so a lost profile or a bad migration does not take the saved windows with it
- **Where in 6.x:** `src/popup/views/TabOptions.tsx` (export/import already exist there), worker alarm
- **Notes:** Related: #161 (automatic session saving), #39 (restore error message), #53
- **Status (2026-10-10):** **Open**: export and import of saved windows and of settings exist in `TabOptions.tsx`, but nothing writes backups on a schedule (the only alarm is the hourly cleanup in `service_worker.ts:31`)

</details>

#### 5.9 · Font size and weight settings

- **Where:** `src/helpers/settings.ts`, `src/popup/views/TabOptions.tsx`, `css/popup.css` root tokens
- **Fix:** two options-page settings, text size (small / normal / large) and text weight (normal / bold), applied as `--tmp-font-size` and `--tmp-font-weight` on the popup root. Keep tile grid metrics in `rem`.

<details><summary>Original finding (2026-09-22)</summary>

- **Feature / fix:** **Font size and weight settings**
- **Spec:** Asked in #58 (with the Rows view), #197 (bigger titles), #99 (font options for dark mode). Two settings on the options page: text size (small / normal / large) and text weight (normal / bold), stored like the other settings (`helpers/settings.ts`) and applied as `--tmp-font-size` / `--tmp-font-weight` custom properties on the popup root, so every layout picks them up (list rows, strip titles, window titles, chips scale with `em`). Also mirror them in the boot cache so the first frame is right
- **Where in 6.x:** `src/helpers/settings.ts`, `src/popup/views/TabOptions.tsx`, `css/popup.css` root tokens
- **Notes:** Keep the tile grid metrics in `rem`, only text in `em`, or the block layouts reflow with the setting
- **Status (2026-10-10):** **Open**: no font settings in `helpers/settings.ts`, and no `--tmp-font-size` in `css/` or `src/`. 7.0.0 shipped a `compact` switch (`settings.ts:36`), which is density, not text size or weight

</details>

#### 5.4 · Auto-title length cap (needs testing)

- **Where:** `src/popup/windowName.ts`
- **Fix:** render the count as its own element. Re-test the 36-character cap (14 in `blocks`) against the new naming and the title trimming at `Window.tsx:138-160`.

<details><summary>Original finding (2026-09-22)</summary>

- **Feature / fix:** **Auto-title length cap** (needs testing)
- **Spec:** `Window.topEntries()` currently keeps at most 2–3 hostnames and appends "& N more", regardless of how long they are, so a window with two long hostnames overflows the title bar. Prototype: after sorting by frequency, sum the entry lengths and pop entries from the end while the total exceeds a cap — 36 characters normally, 14 in the `blocks` layout — always keeping at least one, and count the popped ones in "& N more".
- **Where in 6.x:** `src/popup/views/Window.tsx:761-790` (`topEntries`)
- **Notes:** Test against the existing 3-entry special case and against the newer title-trimming logic at `Window.tsx:138-160`, which already shortens individual entries; the cap may need to be a prop from the layout, since `topEntries` has no access to it today
- **Status (2026-10-10):** **Changed**: `Window.topEntries()` no longer exists. The automatic name is built in `src/popup/windowName.ts` (public-suffix site names, up to 3 sites, then " & N more", compact form "+ N") with no character cap. Seen in 7.0.0: in the Rows view a long automatic name is cut by the fixed title column, so the "+ N" can disappear; render the count as its own element

</details>

</details>

### Done in 7.1.0

<details><summary>1 item</summary>

- <a id="i-5-1"></a>🟢 **5.1** Windows are sorted by more than age. Done another way, in PR #345: a Window order button in the header with six orders, not the prototype's eight (Last active, Order opened, Name, Colour, Tab count, Position on screen; no "Fixed", no "Window Size", and "Position on screen" covers left then top). Picking the active order again reverses it, the keys `1` to `6` pick and `Esc` closes. The settings are `sortOrder`, `sortReverse` and `separateMinimized`; with "Separate minimized windows" off, minimized windows are listed in their place. The comparator is `src/helpers/windowOrder.ts`. See 7.7 and 7.8.

</details>

### Done in 7.0.0

<details><summary>1 item</summary>

- <a id="i-5-6"></a>🟢 **5.6** Favicons that arrive after first paint. `Tab.tsx` `componentDidUpdate` re-resolves when `status`, `favIconUrl`, `url` or `pendingUrl` changed. The optional delayed retry was not added.

</details>

Items from the same branch that were reviewed and deliberately **not** carried over: an opaque `.color1`–`.color25` palette with `!important` (6.x uses a translucent palette on purpose), a Tahoma/Geneva font stack, removed box-shadows, a `react-tooltip` integration that was already disabled in the prototype, a `focusOnTabAndWindow` that moved windows to `left: 0, top: 0` on every focus (a bug), and a tab-number prefix (`1. Title`) in tab titles.

## P6 — Found after the release (2026-10-09/10)

> [!NOTE]
> **22 items.** 🟢 8 are done in 7.1.0. Ten were added on 2026-12-10. Two are on the shortlist. The rest wait.

New since the review. Sources: Copilot's last pass on PR #273, the Firefox test run (`tools/firefox-check`, Firefox 157: 72 pass, 6 fail, none caused by Firefox-only code), and things seen while recording the update clips and store shots. Added on 2026-12-10: the limits and missing hand checks that the 7.1.0 pull requests name (6.15 to 6.18, 6.20 to 6.22), and two feature requests filed since the release (6.13, 6.14).

### Do next (shortlist)

| | Item | What is wrong | Where | Fix |
|:-:|---|---|---|---|
| 🟠 | <a id="i-6-15"></a>**6.15** Hand checks the 7.1.0 pull requests still ask for | Several merged fixes were verified by unit tests or headless runs only, and their PRs say what was not tried: favicons in a real incognito window (PR #317), a drag from a web page onto Tab Manager (PR #319), the three drag fixes in real Firefox and with the toolbar popup or the sidebar as the receiving page (PR #328), the 200 px popup in a real action popup and in Firefox (PR #334), the "Keep names and colors exactly after a restart" button clicked in the Firefox toolbar popup (PR #339), window names after a restart with a signed, installed build (PRs #338, #339, #340), names and colours staying fresh in real Firefox (PR #343), the missed-click rule in real Firefox and in the real toolbar popup (PR #344), the Window order menu in the Firefox sidebar and the pop-out window (PR #345), a search typed with real keys while the popup boots, and window names in Firefox with the `sessions` permission and after a restart (PR #346), the 2 s position poll in the real Firefox sidebar over a long time (PR #347), and the icon's right-click menu in a real browser (PR #348). One part was done before the release: the real update check of PR #349 (Chrome for Testing 160, Firefox 158 and Developer Edition 163 on macOS, an update from the released 7.0.0) found the changelog page opening once, no prompt, the extension still enabled, and names, colours, saved windows and settings kept. Still not tried after the release: the real toolbar popup and the Firefox sidebar for the fixes above, Windows and Linux, and an update served by the stores themselves. | no code. `tools/firefox-check` reports drags as MANUAL | run what is left by hand, on the released 7.1.0. |
| 🟠 | <a id="i-6-5"></a>**6.5** A deleted saved window can stay stored | In Firefox, deleting a saved window or saved tabs and closing Tab Manager right away sometimes keeps them stored: the write on `pagehide` is dropped when the page is torn down first (F14 passed 17 of 20 times on `master`, the stricter variants 1 to 6 of 10). A name typed in the last 300 ms before the close can be lost the same way. Chrome finished these writes in every headless run. | `src/popup/pendingDelete.ts` (`pagehide` flush) | write the delete at once and keep only the Undo in memory. PR #330 tried a larger fix and was dropped, see the fold. |

<details><summary>Full locations and original findings for these 2 items</summary>

#### 6.15 · Hand checks the 7.1.0 pull requests still ask for

- **Where:** no code. `tools/firefox-check` reports drags as MANUAL. The lists are in the "Not tested", "Not checked" and "Limits of the check" parts of PRs #317, #319, #328, #334, #338, #339, #340 and #343 to #348
- **Fix:** run what is left by hand, on the released 7.1.0. Done so far: the update from 7.0.0 in real Chrome and Firefox on macOS (PR #349, "Real update check"). PR #328 also asks whether a tab dropped on an empty part of another Tab Manager page makes the browser load the tab's address there.

#### 6.5 · A deleted saved window can stay stored

- **Where:** `src/popup/pendingDelete.ts` (`pagehide` flush); the dropped attempt is on the branch `flush-on-close`
- **Fix:** write the delete at once and keep only the Undo in memory. PR #330 tried another way: a journal of pending writes in `storage.local` that the worker applies once the page is gone. It was closed without a merge on 2026-12-07. The PR has no closing note; each of its five review rounds still found races between the journal, late writes of the closing page and other open pages, and the PR text itself names a window that stays open.

</details>

### Open

| | Item | What is wrong | Where | Fix |
|:-:|---|---|---|---|
| 🟡 | <a id="i-6-9"></a>**6.9** The new-window icon blurs at 16 px | The title-bar dots of the new-window icon blur into a stripe at 16 px. | `src/icons/families/muted.ts` | redraw the 16 px variant. |
| 🟡 | <a id="i-6-10"></a>**6.10** Firefox minimized-window restore is untested on multiple monitors | Restore bounds for minimized windows on Firefox are untested on a real multi-monitor setup. | `background/windows.ts` restore path | hand check. |
| 🔵 | <a id="i-6-11"></a>**6.11** No Undo for closing tabs and windows | Undo does not exist for closing tabs and windows (Ctrl+Delete, middle click, the close buttons). The `sessions` API (`sessions.getRecentlyClosed` + `sessions.restore`) would bring tabs back with history. | new feature; needs the `sessions` permission (optional, requested on first use) | show the Undo notice after a close and restore on Undo or Ctrl+Z. Without the permission, reopen the urls at the old index. |
| 🔵 | <a id="i-6-12"></a>**6.12** Saved windows, later | The name screen could show tab count and saved date. Also open: pin and unpin saved tabs; keyboard moves for tabs (Alt+arrows, focusable cards); the Undo of an emptying move lives only in the popup that offered it (8 s); the multi-tab drag image keeps its size in compact mode and at popup zoom. | `Session.tsx`, `WindowOptions.tsx`, `pendingDelete.ts`, drag image in `TabManager.tsx` | decisions of 2026-10-07, in the maintainer's queue. |
| 🔵 | <a id="i-6-13"></a>**6.13** Open a saved window with its tabs asleep ([#337](https://github.com/stefanXO/Tab-Manager-Plus/issues/337)) | Opening a saved window with many tabs loads all of them at once, which takes long. The request: open the tabs suspended and let each one load when it is used. **In a PR (branch `claude/restore-asleep`), together with the Undo of closed tabs.** | `createWindowWithSessionTabs` in `src/service_worker/background/windows.ts` | to try: create every tab but the active one asleep. Firefox takes `discarded: true` in `tabs.create`; Chrome has no such flag, so there the tab would be discarded right after it is created. Could be an option. |
| 🔵 | <a id="i-6-14"></a>**6.14** A "Duplicate this tab" button ([#309](https://github.com/stefanXO/Tab-Manager-Plus/issues/309)) | A tab that the browser's tab strip does not show cannot be duplicated with the mouse; Tab Manager Plus has no duplicate action. | the action buttons in `TabManager.tsx`; a new worker command | a button with the hover text "Duplicate this tab" that calls `tabs.duplicate`. |
| 🟡 | <a id="i-6-16"></a>**6.16** In Chrome, a held tab drag makes the own-tab page narrower | With Tab Manager Plus in a tab of its own (not the toolbar popup), a dragged tab that rests for about a second makes Chrome slide in a panel of its own from the side. The page gets 80 to 240 px narrower, the cards move under a still pointer, and a release can land in Chrome's zone. It looks like Chrome's split view drop zone for dragged links. Seen in Chrome 158 on macOS while testing PR #333; `master` before it does the same. | the drag data set in `Tab.tsx:270-278` (the tab's address as `Text` and `text/uri-list`) | open an issue. To check: whether the drag has to carry the address on Chrome (Firefox starts no drag without plain text, PR #328). |
| 🟡 | <a id="i-6-17"></a>**6.17** Pop-out window: three known limits | Left as they are in PR #322: un-minimizing gives a normal window, not a maximized one; a move made in the last second before closing is not saved; with the icon set to open the pop-out window, the "click again goes back" step works from the keyboard shortcut only, because a mouse click on the icon focuses the browser window first. Not tested there: Edge, Brave, Vivaldi, Opera, Linux and Chrome incognito. | `src/popup/popoutBounds.ts`, `src/service_worker/ui/open.ts` | wait for reports. Docking the window at a screen edge was left out of the PR. |
| 🟡 | <a id="i-6-18"></a>**6.18** Very small popups are still cut | Two cases the PRs name as not handled. At 400 % browser zoom (a viewport of 200x150) the top bar and the bottom bar are together taller than the popup (PR #321). The short layout without the top bar follows the Popup Height setting, not the room Firefox gives the panel, so a 400 px setting that a small screen caps keeps its top bar (PR #334). | `hidesTopBar` in `src/helpers/popup_size.ts:39`, `css/layout/narrow.css` | let `hidesTopBar` use the height the popup really gets; decide whether 400 % zoom needs a layout of its own. |
| 🔵 | <a id="i-6-20"></a>**6.20** The selection is lost when the popup closes, and on a click on a window name | Left out of PR #344 on purpose. A click on a window name opens the name dialog and clears the selection. And the selection is gone when the popup is opened again, which [#152](https://github.com/stefanXO/Tab-Manager-Plus/issues/152) also asks to keep. Since that PR, a click on a card's background no longer switches to the window while tabs are selected; the tabs or a cleared selection do. | `src/popup/cardClick.ts`, the name click in `Window.tsx`, the selection state in `TabManager.tsx` | to try: keep the selection when the name dialog opens, and store it for the session so a reopened popup has it. |
| 🟡 | <a id="i-6-21"></a>**6.21** A window minimized without a focus change keeps its old place in the list | What is left of the known limits of PR #345. PR #347 closed the moved-window part: in the order "Position on screen", Firefox, which has no event for a moved window, now looks at the windows' places every 2 s while the page is visible, and the boot data notes a window moved while the popup opens. Still open, and older than both PRs: a window minimized without a focus change (through the API) stays in its old place until the next tab or focus event, because the list does not listen for a window's state. PR #347 covers it only inside the Position order (its poll also sees a minimized or restored window). | `syncBoundsPoll` and `pollBounds` in `TabManager.tsx:1915-1925`, `boundsSignature` in `src/helpers/windowOrder.ts:137` | to try: refresh the list when a window's state changes, in every order. |
| 🟡 | <a id="i-6-22"></a>**6.22** In Firefox, a window without a name shows its tab's title, not the automatic name | Seen in PR #346 and not changed there: Firefox gives every window a title, the active tab's title, and the card takes the title before the automatic name. So an unnamed Firefox window never shows the automatic name ("GitHub, Claude & 3 more") that Chrome shows. Settled from the same PR: its one rule for the card (the given name, else the window title, else the automatic name) makes a named Firefox window read "Alpha" when the popup opens, where it read "Alpha - alpha-one". The maintainer confirmed that choice on 2026-12-10, and the 7.1.0 changelog has the line. | `givenName` in `src/popup/windowName.ts:876`, used in `Window.tsx:98,114` | to decide: whether an unnamed Firefox window should show the automatic name. |

<details><summary>Full locations and original findings for these 12 items</summary>

#### 6.9 · The new-window icon blurs at 16 px

- **Where:** `src/icons/families/muted.ts`
- **Fix:** redraw the 16 px variant.

#### 6.10 · Firefox minimized-window restore is untested on multiple monitors

- **Where:** `background/windows.ts` restore path
- **Fix:** hand check.

#### 6.11 · No Undo for closing tabs and windows

- **Where:** new feature; needs the `sessions` permission (optional, requested on first use)
- **Fix:** show the Undo notice after a close and restore on Undo or Ctrl+Z. Without the permission, reopen the urls at the old index.
- **Status (2026-12-15):** in PR #375 for 7.2.0, not merged.

#### 6.12 · Saved windows, later

- **Where:** `Session.tsx`, `WindowOptions.tsx`, `pendingDelete.ts`, drag image in `TabManager.tsx`
- **Fix:** decisions of 2026-10-07, in the maintainer's queue.

#### 6.13 · Open a saved window with its tabs asleep

- **Where:** `createWindowWithSessionTabs` in `src/service_worker/background/windows.ts`
- **Fix:** to try: create every tab but the active one asleep. Firefox takes `discarded: true` in `tabs.create`; Chrome has no such flag, so there the tab would be discarded right after it is created. Could be an option.

#### 6.14 · A "Duplicate this tab" button

- **Where:** the action buttons in `TabManager.tsx`; a new worker command
- **Fix:** a button with the hover text "Duplicate this tab" that calls `tabs.duplicate`.

#### 6.16 · In Chrome, a held tab drag makes the own-tab page narrower

- **Where:** the drag data set in `Tab.tsx:270-278` (the tab's address as `Text` and `text/uri-list`)
- **Fix:** open an issue. To check: whether the drag has to carry the address on Chrome (Firefox starts no drag without plain text, PR #328). Source: PR #333, "Not tested, and what was seen on the way".

#### 6.17 · Pop-out window: three known limits

- **Where:** `src/popup/popoutBounds.ts`, `src/service_worker/ui/open.ts`
- **Fix:** wait for reports. Docking the window at a screen edge was left out of the PR. Source: PR #322, "Left as they are, known" and "Not tested".

#### 6.18 · Very small popups are still cut

- **Where:** `hidesTopBar` in `src/helpers/popup_size.ts:39`, `css/layout/narrow.css`
- **Fix:** let `hidesTopBar` use the height the popup really gets; decide whether 400 % zoom needs a layout of its own. Source: PR #321, review round, and PR #334, "Not tested".

#### 6.20 · The selection is lost when the popup closes, and on a click on a window name

- **Where:** `src/popup/cardClick.ts`, the name click in `Window.tsx`, the selection state in `TabManager.tsx`
- **Fix:** to try: keep the selection when the name dialog opens, and store it for the session so a reopened popup has it. Source: PR #344, "Left out on purpose" and "Trade-off".

#### 6.21 · A window minimized without a focus change keeps its old place in the list

- **Where:** `syncBoundsPoll` and `pollBounds` in `TabManager.tsx:1915-1925`, `boundsSignature` in `src/helpers/windowOrder.ts:137`; the boot part is `moved()` in `src/popup/boot.ts`
- **Fix:** to try: refresh the list when a window's state changes, in every order. Source: PR #345, "Seen on the way", and PR #347, which fixed the moved-window limits.

#### 6.22 · In Firefox, a window without a name shows its tab's title, not the automatic name

- **Where:** `givenName` in `src/popup/windowName.ts:876`, used in `Window.tsx:98,114`
- **Fix:** to decide: whether an unnamed Firefox window should show the automatic name. Source: PR #346, "Seen on the way, not changed here". The other question of that PR, the short name of a named window, was confirmed on 2026-12-10 and is in the changelog.

</details>

### Done in 7.1.0

<details><summary>8 items</summary>

- <a id="i-6-1"></a>🟢 **6.1** The freshness bars went stale. PR #325: `nextFreshChange()` in `src/popup/freshness.ts` gives the time to the next level change and `FreshTimer` holds one timer for the page, in the List view only. Leftover: the hover text "active ... ago" still changes only when the list redraws.
- <a id="i-6-2"></a>🟢 **6.2** Dropping our own drag on the search box typed text into it. PR #328: capturing `dragover` and `drop` listeners refuse our own drags over a text field (`isOwnDrag`, `isTextField` in `src/popup/dragPayload.ts`). Not checked in real Firefox (see 6.15).
- <a id="i-6-3"></a>🟢 **6.3** Drops onto a saved window in another page did nothing. PR #328: `dropAnswer` accepts a drag the page does not know and reads the tabs from the drop, as the open-window path does; `tools/drag-check` has the cross-page checks.
- <a id="i-6-4"></a>🟢 **6.4** The "Opened 1 saved tab" header was replaced by hover text. PR #328: `showAction` keeps a drop result in front of hover text for 5 seconds.
- <a id="i-6-6"></a>🟢 **6.6** Firefox checklist item 21 was in the wrong order. The checklist was corrected on 2026-12-05: after the plain Delete, a second right-click takes the focus out of the box before Ctrl+Delete. The checklist is not in this repo, so there is no PR. `tools/firefox-check` keeps the old sequence as F21a and has the working one as F21a2.
- <a id="i-6-7"></a>🟢 **6.7** `system.display` was optional and "Show all monitors" was off. PR #325: `system.display` is a required permission of the Chrome build (`manifest.json`), and "Show all monitors" is on for new installs and for everyone who never changed it. An update from 7.0.0 stays enabled, with no new prompt.
- <a id="i-6-8"></a>🟢 **6.8** The popup flipped narrow rules at 540 px or less. Done another way, in PR #335: the narrow rules hang off classes on `<html>` (`upto-199` to `upto-540`, set by `src/helpers/widthClasses.ts`), not off media or container queries. `tests/popupWidthQueries.test.ts` forbids `max-width` queries, and since PR #336 checks every `container-type`. `npm run open:check` guards the opening speed in CI.
- <a id="i-6-19"></a>🟢 **6.19** The popup made 30 storage reads each time it opened. PR #343: names, colours, window order and last-active times are read once with the boot data and followed from `storage.onChanged` (`src/popup/liveStorage.ts`); the window cards get their name and colour as props. 30 reads became 3 on the CI fixture and 117 became 3 on a profile with 34 windows, and `tools/open-check/budget.json` caps them at 6. The measured opening time did not change beyond noise, so there is no changelog line. PR #346 repaired a regression of this change before any release: a search typed while the popup boots found no saved tabs. Not tried in real Firefox (see 6.15).

</details>

Fixed between the review and the release, so not listed above: the discarded-tab icons that stayed at 80 % opacity during a search (`css/components/tab.css:271`), the prefix-only search that selected every tab, the hover slowdown with many tabs (an unguarded `max-width` media query made the popup restyle on every mouse move), and the popup size clamp.

## P7 — Milestone 7.1.0 (2026-10-10)

> [!NOTE]
> **10 items for 7.1.0:** 🟢 6 done in the release · 4 open, 2 of them on the shortlist for the next one. Six are the issues on the [7.1.0 milestone](https://github.com/stefanXO/Tab-Manager-Plus/milestone/2), four come from the maintainer's own notes on release day. A seventh issue joined the milestone later and is done: build-time default settings (#285, PR #332).

### Do next (shortlist)

| | Item | What is wrong | Where | Fix |
|:-:|---|---|---|---|
| 🟠 | <a id="i-7-3"></a>**7.3** The options break out of their box at small widths | At small widths the Theme choice (System, Light, Dark) runs past the box, and the "Donate and Rate buttons" text wraps under its switch instead of staying next to it. | `css/components/controls.css:96` (`.choice`), `css/components/options.css:170` (`@container (min-width: 26rem)`) | let the choice shrink (smaller padding, then wrap), and keep each switch and its label on one row. |
| 🔵 | <a id="i-7-6"></a>**7.6** Font size and weight options ([#99](https://github.com/stefanXO/Tab-Manager-Plus/issues/99)) | Users ask for a font size setting and bold or normal titles. The selected-tab colours in the issue are fixed in 7.0.0. | options, `css/base/tokens.css` | same as [**5.9**](#i-5-9): a size and a weight setting that set CSS variables. Not started; planned for the release after 7.1.0. The issue is still on the 7.1.0 milestone on GitHub. |

### Open

| | Item | What is wrong | Where | Fix |
|:-:|---|---|---|---|
| 🟡 | <a id="i-7-2"></a>**7.2** Side padding is too wide at tiny widths | In very narrow pages, like the Firefox sidebar, the side padding takes space the tabs need. | `css/layout/narrow.css` (the `upto-450` rules; since PR #335 they hang off classes set by `src/helpers/widthClasses.ts`) | smaller side padding below about 320 px. A class for it exists since PR #321 (`upto-313`, where the bottom bar wraps into two rows). |
| 🟡 | <a id="i-7-4"></a>**7.4** Text is a little large at small widths | Together with 7.2 and 7.3: at small widths a slightly smaller font would fit more. | `css/layout/narrow.css`, `css/base/typography.css` | lower the base size a step under a width class (`upto-450` or `upto-313`). `tests/popupWidthQueries.test.ts` forbids `max-width` media queries since PR #335. |

### Done in 7.1.0

<details><summary>6 items</summary>

- <a id="i-7-1"></a>🟢 **7.1** A missed click between two tabs no longer closes the popup ([#152](https://github.com/stefanXO/Tab-Manager-Plus/issues/152)). PR #344: one rule in `src/popup/cardClick.ts` for open and saved window cards. A click within 10 px of a tile or inside the row of action icons does nothing, and while tabs are selected or Shift, Ctrl, Cmd or Alt is held, a click on the card does nothing either. `tools/click-check` clicks the cards with real mouse input (396 of 396). Not tried in real Firefox or the real toolbar popup (see 6.15). Leftover: keeping the selection, see 6.20.
- <a id="i-7-5"></a>🟢 **7.5** The window a dragged tab will land in is outlined ([#97](https://github.com/stefanXO/Tab-Manager-Plus/issues/97)). PR #333: the card under the pointer gets the class `drop-target` (`Window.tsx`, `Session.tsx`, `css/components/drag.css`), for open and saved windows, only where a drop does something. It is cleared on leave, drop and drag end, also when the dragged tile left the page (`DRAG_DONE` in `src/popup/dragDone.ts`). Real mouse drags were run on macOS only.
- <a id="i-7-7"></a>🟢 **7.7** Windows can stay in place when the focus changes ([#160](https://github.com/stefanXO/Tab-Manager-Plus/issues/160)). PR #345, done another way than a "Keep window order" switch: only the order "Last active" follows the focus, and any other order of the Window order menu keeps the windows where they are. "Order opened" never moves them. Also answers #136 and #253.
- <a id="i-7-8"></a>🟢 **7.8** Custom window sorting ([#266](https://github.com/stefanXO/Tab-Manager-Plus/issues/266)). PR #345: a Window order button in the header and the same setting in the options, with six orders (Last active, Order opened, Name, Colour, Tab count, Position on screen), a reverse direction and "Separate minimized windows". The comparator is `src/helpers/windowOrder.ts`; the settings are `sortOrder`, `sortReverse` and `separateMinimized`. See 5.1. PR #347 followed up: keys pressed in the menu stop at the menu, the focus goes back to the list when the menu closes, and a moved window is followed in the order "Position on screen", in Firefox by a look every 2 s. Leftover: a window minimized without a focus change, see 6.21.
- <a id="i-7-9"></a>🟢 **7.9** The tab count badge is short above 999 ([#250](https://github.com/stefanXO/Tab-Manager-Plus/issues/250)). PR #331: `src/helpers/badgeText.ts` shows 1650 as "1.6k" and 12345 as "12k", and the icon's hover text has the exact count.
- <a id="i-7-10"></a>🟢 **7.10** Firefox window names come back after a restart ([#159](https://github.com/stefanXO/Tab-Manager-Plus/issues/159)). PR #326 (matching by fingerprint, see 1.15), PR #338 (the name is back in the window title too), PR #339 (with the optional `sessions` permission Firefox keeps name and colour in the window itself, asked from a button in the name box) and PR #340 (a window whose tabs changed). The issue is still open on GitHub. Leftover: not checked with a signed, installed Firefox build (see 6.15), and the limits in 1.22 and 1.23.

</details>
