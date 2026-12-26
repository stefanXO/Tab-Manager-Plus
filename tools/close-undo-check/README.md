# close-undo-check: closing tabs and windows, and Undo, in a real Chrome

Closing open tabs or a window from the popup shows an Undo notice (#362); Undo or Ctrl+Z brings them
back. The rules are in `src/helpers/closeUndo.ts` (unit tests: `tests/closeUndo.test.ts`); `check.mjs`
runs them through Chrome itself, against the built extension.

```sh
node build.mjs                                  # build/chrome
node tools/close-undo-check/check.mjs           # every mode, ~1 min
node tools/close-undo-check/check.mjs --only address
npm run undo:check
```

It opens two windows of local pages and the popup, closes tabs the ways the popup offers (middle click,
Ctrl/Cmd+Delete, the trash button, a window's close button) with the browser's own mouse and key input,
reads the Undo notice, takes the close back (the Undo button or Ctrl/Cmd+Z) and compares the windows
the browser reports with the ones from before: the same tabs in the same order, pinned and active as
they were, a closed window back with its place and size. It also closes the window a Tab Manager Plus
page sits in (the page goes with it) and checks that the next page offers that Undo, once. The popup
page opens as a tab in the harness's own window (Edge would put a plain new page into a test window).

Three modes, one browser each:

| mode | what it is | how the tabs come back |
| --- | --- | --- |
| `address` | the build as it is, the permission question already asked once | by address (`tabs.create`, `windows.create`), without their history |
| `sessions` | a copy of the build with `sessions` as a required permission | through the browser's recently closed list (`sessions.restore`), with their history |
| `ask` | the build as it is, first Undo ever | the popup asks for the optional `sessions` permission and that Undo opens the addresses at once (it does not wait for the answer); a second Undo does not ask again |

A headless Chrome answers the permission question on its own (it grants it), so the `ask` mode cannot
show the real question, or a "no". That part is a hand check: close a tab, click Undo, answer the
browser's question both ways.

It exits 1 when any check fails (2 when `build/chrome` is missing). Headless, own profile, never a
visible browser. Run it when the close handlers in `TabManager.tsx` or `Window.tsx`, the notices, or
`closeUndo.ts` (helper and worker) change. Firefox has the same checks in `tools/firefox-check` (U1 to U5).
