# group-check: the browser's tab groups, in a real browser

```sh
node build.mjs                              # build/chrome
node tools/group-check/check.mjs            # ~2 min, about 150 checks
node tools/group-check/check.mjs --optional # the build as it is: no permission, no groups shown, nothing broken
CHROME_PATH=<msedge> node tools/group-check/check.mjs   # the same on Edge
```

Starts its own headless Chrome for Testing (`~/.cache/puppeteer`, or `CHROME_PATH`) on a throwaway profile,
installs a copy of `build/chrome`, opens two windows with real pages and a group, and drives the popup with the
browser's own mouse and keys. What the popup did is read back from the browser (`chrome.tabs`, `chrome.tabGroups`).
Exits 1 when a check fails, 2 when the build is missing. Run it when `src/helpers/tabGroups.ts`,
`TabGroupHeader.tsx`, `GroupMenu.tsx`, `groupBand.tsx`, the group parts of `Window.tsx` or the manifest's permissions change.

What it checks:

- **The manifest adds no permission warning.** `tabGroups` as a required permission adds the install warning
  "View and manage your tab groups", and Chrome disables an extension whose update adds a warning until the user
  accepts it. The build must list it under `optional_permissions` only. The warnings are the browser's own answer
  (`chrome.management.getPermissionWarningsByManifest`).
- **The popup shows a group** (Blocks): one name label with the name, no box and no header row, its tabs marked,
  the label's bar in the group's color and no box around it, 2 grid columns wide for "Work" (a label is 1 or 2) and a tile tall, every tile of the window on a column of the card's grid and as wide as a tile of a window without groups (measured from the grid, not a fixed size),
  ⋯ hidden until hover; a rename in the browser follows.
- **Collapse is the browser's**: a click on the label collapses the browser's group, the tiles leave and the label
  shows the count; a search still shows a matching tab of the collapsed group; expanding and collapsing in the
  browser show here; a second click expands it.
- **The options menu** (⋯): the name field has the focus, the menu is inside the popup, nine swatches with the
  current one ringed, no "Add selected tabs" without a selection, "Delete group" last; a swatch recolors and the menu
  stays; keys typed in it do not reach the search box; Enter renames and closes, Escape closes without renaming,
  a click outside keeps the typed name; "Add selected tabs" shows the count and adds; Ungroup takes every tab out.
- **The list view**: one header line with "2 tabs", the chevron centred on the favicons and the name on the titles;
  a click on it collapses the browser's group and leaves the line alone; expanding in the browser brings the rows
  back; its ⋯ opens the menu without collapsing.
- **Move a group** with real drags (Chrome's drag pipeline, as `tools/drag-check` drives it: the label pressed
  and moved, `Input.setInterceptDrags`, `Input.dispatchDragEvent`; every drag ends with a drop or a dragCancel and
  the interception off, also when a step fails): a press on ⋯ starts no drag; the drag carries the group and no
  text; the label of window B dropped on the left half of a tab of window A puts the whole group there, before that
  tab, with its name, color and tabs, and window B loses them; dragged forward within its window onto the last
  tab's right half it goes to the end; dropped in the first half of another group of three it lands right before
  that group, in its second half right after it, both whole; `[Solo] a [Two Two] b`: Solo dropped before b goes
  past Two, and dropped before Two it goes back to right after a. The menu: "New tab in group" on a collapsed group
  adds a tab at the group's end and expands it, "Move to new window" leaves a new window holding exactly the
  group's tabs with its name and color. The List view's header line dragged onto the top of the first tab puts the
  group first. A failed check prints every window's tabs with their group ids, the groups and the popup's last
  notice.
- **Group selected** with the popup in another window than the tabs: the new group is made in the tabs' own window.
  (Left to itself the browser makes a new group in the popup's window and moves the tabs there.)
- **A saved tab opened between two tabs of a group** joins it; opened at the end of the window it does not.
- **Save and restore**: the saved window remembers the group and its tabs; restored while another window has the
  focus, the group comes back in the restored window and the focused window is untouched. The saved card shows the
  two tabs on the band with the name label, which has no ⋯.
- **Undo of a close**: closed from the popup, then the Undo notice clicked, and the windows are as before, groups
  with name, color and collapsed state, with no error logged by the popup or the worker. The closes: one tab of a
  group; every tab of a group; a window with two groups, one collapsed; the two tabs of a group one after the other,
  undone in both orders (one group again, not two).
- **"Delete group"** in the ⋯ menu closes the group's tabs with one notice, and Undo brings the group back: open,
  collapsed, and as every tab of its window, which closes and comes back too.
- Both run twice: by address, and through the browser's recently closed list (`sessions`, which Chrome grants when the
  first Undo asks for it). In the second run the entries of each close must be gone from that list after the Undo:
  only a restore takes them out. With `--optional` a close and its Undo still bring the tabs back in place, without
  errors.

A headless browser cannot answer the question an optional permission asks, so the checks install the copy with
`tabGroups` granted up front. Turning "Show tab groups" on and off in the options (the browser's own question, the
list following without a reload) is a hand check. Firefox has its own seven checks in `tools/firefox-check`
(G01 to G07: the label and its menu, Group selected, save and restore, collapse through the label, "Move to new window", "Delete group" and Undo, the menu in the real toolbar popup;
real drags are not possible in a headless Firefox, so moving a group by dragging is a hand check there).
