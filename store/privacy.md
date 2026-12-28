# Privacy practices

> Version 7.1.0 (2026-12-10)

## Single Purpose

Tab Manager Plus helps working with many tabs in Chrome at the same time. Search through your tabs instantly, save windows for later, limit open tabs per window - and many more features to make working with a lot of tabs much easier.

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `tabs` | permissions | Tab Manager Plus will need the tab permission to access the active open tabs in your Chrome and display them in a list. It will also allow you to move them between windows, close them, open new ones, save them, and more. |
| `contextMenus` | permissions | When right-clicking on the Tab Manager Plus popup icon, a context menu is displayed with further options. |
| `storage` | permissions | We save your settings to the Chrome storage. This way when you restart your browser, or open Tab Manager again, your settings are saved properly. |
| `unlimitedStorage` | permissions | Saved sessions hold the titles and urls of every tab of a saved window. Users with many saved windows exceeded the 10 MB `storage.local` quota and lost sessions; this lifts the quota. |
| `favicon` | permissions | We show the favicons of all tabs in the Tab Manager Plus overview. |
| `alarms` | permissions | Runs an hourly cleanup that forgets the names and colors of windows closed more than a week ago, so a new window cannot inherit an old name. An alarm is used because the background worker does not stay alive. |
| `sessions` | optional permission | Never asked for at install or update. Tab Manager Plus requests it the first time the user clicks Undo after closing tabs or a window from Tab Manager Plus; that first Undo opens the addresses again at once. Firefox shows the question "Access recently closed tabs"; Chrome grants it without a question, because the extension already has `tabs` (tested 2026-12-15, Chrome for Testing 158). From then on, if it was allowed, Undo brings closed tabs back through the browser's list of recently closed tabs (`sessions.getRecentlyClosed`, `sessions.restore`), so they return with their history and in their old place. That list is read only when Undo is clicked, only to find the tabs just closed, and nothing from it is stored or sent anywhere. Without the permission, Undo opens the addresses again. What a close noted for Undo (the addresses and places of the closed tabs and, while "Show tab groups" is on, the names and colors of their tab groups) is kept in the browser's session storage until it is undone (a tab found still open at that moment: for one minute more), for ten minutes at most and for the ten newest closes only; it is never written to disk or sent anywhere, and the browser drops it when it quits. In Firefox the same permission can also be allowed with a button in the box where a window is named: then a window's name and color are also stored in the window itself (`sessions.setWindowValue`), so each window gets exactly its own name back when Firefox restores it after a restart. Allowed that way, it also serves Undo, without a second question; allowed by the first Undo, it also serves the names and colors, which are then stored in the window the same way. |
| `cookies` | permissions (Firefox only) | Only so that Undo after closing tabs from Tab Manager Plus can open a tab again in its Firefox container: Firefox lets an extension open a tab in a container (`cookieStoreId`) only with this permission. No cookie is read, written or removed, and without host permissions the `cookies` API reaches no site's cookies. Firefox shows no question for it. The Chrome version does not request it. |
| `system.display` | permissions (Chrome only) | Reads the screen layout, on this computer only, for: (a) restoring a saved window on the screen it was saved on and fitting it to that screen; (b) placing the pop-out window on the screen of the browser window it was opened from; (c) the "Show all monitors" option, which shows a map of all monitors in the window's stats card and which monitor the window is on; (d) "Minimize inactive windows", which minimizes the other windows on the monitor of the window that got focus. Chrome lists no install warning for this permission. The Firefox version does not request it. |
| `tabGroups` | optional permission in Chrome and Edge; permission in Firefox | In Chrome and Edge it is never asked for at install or update: the browser asks only after a click on "Show tab groups" in the options. Firefox shows no question for it. The popup reads the names and colors of your tab groups and which tabs are in which group, so it can show them in the list. It changes a group only when you click for it: rename it, change its color, collapse or expand it (a click on the group's name does this in the browser too), move it to another place or window when you drag its name or pick "Move to new window", open a new tab in it, group tabs, ungroup tabs, and close all of a group's tabs with "Delete group" (Undo brings them back). Moving tabs by dragging them in the list can also put them in a group or take them out of one. When a saved window is restored, or a close is undone, its groups come back with their names, colors and collapsed state. Saved windows keep their groups in the browser's own storage on this computer. Nothing leaves the browser. When you turn "Show tab groups" off, the permission goes back to the browser. |

**Are you using remote code?** No, I am not using remote code.

## Data Collection

**Does the extension collect user data?** No. No data type is checked, so the store page
shows "The developer has disclosed that it will not collect or use your data."

| Data Type | Collected? |
|-----------|-----------|
| Personally identifiable information | No |
| Health information | No |
| Financial and payment information | No |
| Authentication information | No |
| Personal communications | No |
| Location | No |
| Web history | No |
| User activity | No |
| Website content | No |

## Data Use Certification

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

## Privacy Policy

**Privacy Policy URL**

https://github.com/stefanXO/Tab-Manager-Plus/blob/master/PRIVACY.md
