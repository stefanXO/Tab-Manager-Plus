# Permissions (manifest.firefox.json)

Facts match `../privacy.md`. No host permissions, no remote code, no data collected
(`data_collection_permissions.required: ["none"]`). One optional permission, `sessions`
(table below). `system.display` is Chrome only ("Show all monitors" is not offered, and "Minimize inactive windows" minimizes every other window instead of those on one monitor).

| Permission | Why |
|------------|-----|
| `tabs` | Lists the open tabs and windows; moves, closes, pins, discards and saves them. |
| `contextMenus` | Menu on the toolbar icon with further options. |
| `storage` | Saves settings, window names and colors in the browser. |
| `unlimitedStorage` | Saved windows hold the title and address of every tab; many of them exceed the 10 MB `storage.local` quota. |
| `sessions` (optional) | Not asked for at install or update. Asked for the first time the user clicks Undo after closing tabs or a window from Tab Manager Plus, or offered by a button in the box where a window is named ("Keep names and colors exactly after a restart"). Allowed either way, it serves both: Undo brings the tabs just closed back through the list of recently closed tabs (`sessions.getRecentlyClosed`, `sessions.restore`), with their history; the list is read only when Undo is clicked, only to find those tabs, and nothing from it is stored or sent. And a window's name and color are written into the window itself (`sessions.setWindowValue`), so a window Firefox restores gets exactly its own back. |
| `cookies` | Only so that Undo after closing tabs from Tab Manager Plus can open a tab again in its container (Firefox lets `tabs.create` and `windows.create` take a `cookieStoreId` only with this permission). No cookie is read, written or removed; without host permissions the `cookies` API reaches no site's cookies. Firefox shows no question for it. |
| `tabGroups` | Shows the browser's tab groups with their names and colors in the list. A group is changed only by the user's own action: rename, recolor, collapse, move, group and ungroup tabs, a new tab in it, or "Delete group", which closes its tabs. Restoring a saved window and undoing a close bring its groups back. Firefox shows no question for it. |
| `alarms` | Hourly cleanup that forgets names and colors of windows closed more than a week ago. The background script is event-driven and does not stay alive. |

Other manifest parts: `sidebar_action` (the Firefox sidebar panel, `popup.html?panel=true`),
background `scripts` (no service worker), gecko id `{45f2dc53-96cd-4c41-91f6-f4a73a8fb2b0}`,
`strict_min_version` 140.0. No `gecko_android` entry: Firefox for Android add-ons have no windows, sidebar or
toolbar popup, so the extension is desktop only.

## Build from source (for the reviewer)

The uploaded package is bundled with esbuild (not minified by hand). The source code
package `tab-manager-plus-7.1.0.source.zip` is the git tree of tag 7.1.0, which it was built from. To rebuild:

1. Node.js 22.18 or newer (tested with 24.21), npm 10 or newer, any OS.
2. `npm ci`
3. `npm run build:firefox`
4. The add-on is in `build/firefox/`; its files are identical to the uploaded package.
