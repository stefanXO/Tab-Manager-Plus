# close-check: changes made right before the page closes are kept

A delete of a saved window (or of saved tabs) waits for its Undo countdown, and a name typed on the
name screen is written a moment after the last key. The page writes them when the wait ends and as it
closes; for the page closing first, it also keeps them in a journal in storage (`pendingWrites:<owner>`)
with a port to the background open, and the background applies the journal when the port closes
(`src/popup/pendingJournal.ts`, `src/service_worker/background/pendingWrites.ts`).

```sh
node build.mjs                                   # build/chrome
node tools/close-check/check.mjs                 # every case 10 times, ~4 min
node tools/close-check/check.mjs --repeat 30 --only "(action)"
```

Each case makes the change and closes the page in the same script, then reads `storage.local`: the
change must be stored within 3 s. In the own tab, `popup.html?popup` in a tab, the pop-out window and the
toolbar button's real popup; plus Undo, the countdown ending with the page open, the background applying
a journal alone, the service worker stopped during the countdown, a name typed then a colour picked at
once, Undo followed by a close before the journal is emptied (the page's writes held back), a delete
taken back on the port, a journal no port owns applied after the background restarts, and a refused name
write that keeps the typed name in the journal. Prints passes/N per case, exits 1
on any failure. Headless Chrome for Testing with a fresh temporary profile (as `tools/drag-check`).

Firefox: `node tools/firefox-check/run.mjs --headless --skip-upgrade --only F14 --repeat 30` runs the same
cases there (F14, F14w-*, F14t, F14u, F14r).
