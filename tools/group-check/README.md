# group-check: the browser's tab groups, in a real browser

```sh
node build.mjs                              # build/chrome
node tools/group-check/check.mjs            # ~30 s, about 35 checks
node tools/group-check/check.mjs --optional # the build as it is: no permission, no groups shown, nothing broken
CHROME_PATH=<msedge> node tools/group-check/check.mjs   # the same on Edge
```

Starts its own headless Chrome for Testing (`~/.cache/puppeteer`, or `CHROME_PATH`) on a throwaway profile,
installs a copy of `build/chrome`, opens two windows with real pages and a group, and drives the popup with the
browser's own mouse and keys. What the popup did is read back from the browser (`chrome.tabs`, `chrome.tabGroups`).
Exits 1 when a check fails, 2 when the build is missing. Run it when `src/helpers/tabGroups.ts`,
`TabGroupHeader.tsx`, the group parts of `Window.tsx` or the manifest's permissions change.

What it checks:

- **The manifest adds no permission warning.** `tabGroups` as a required permission adds the install warning
  "View and manage your tab groups", and Chrome disables an extension whose update adds a warning until the user
  accepts it. The build must list it under `optional_permissions` only. The warnings are the browser's own answer
  (`chrome.management.getPermissionWarningsByManifest`).
- **The popup shows a group**: one header with the name, its tabs marked, the box in the group's color, and a
  rename in the browser follows.
- **The header's buttons**: next color, rename, collapse in the list only (the browser's group stays open), add the selected tabs (the button shows only once a selected tab of the window is outside the group), ungroup (also
  right after a tab was added, when the list is a moment behind the browser).
- **Group selected** with the popup in another window than the tabs: the new group is made in the tabs' own window.
  (Left to itself the browser makes a new group in the popup's window and moves the tabs there.)
- **A saved tab opened between two tabs of a group** joins it; opened at the end of the window it does not.
- **Save and restore**: the saved window remembers the group and its tabs; restored while another window has the
  focus, the group comes back in the restored window and the focused window is untouched. The saved card shows the
  group's bars on its tabs.

A headless browser cannot answer the question an optional permission asks, so the checks install the copy with
`tabGroups` granted up front. Turning "Show tab groups" on and off in the options (the browser's own question, the
list following without a reload) is a hand check. Firefox has its own three checks in `tools/firefox-check`
(G01 to G03).
