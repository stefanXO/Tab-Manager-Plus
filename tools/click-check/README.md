# click-check: real clicks next to the tabs

A click that slips off a tab lands on the window card. Until 7.1.0 the card took every such click:
an open window got the focus, a saved window was restored, and the popup closed, selection gone (#152).
`src/popup/cardClick.ts` now decides which of those clicks act; `check.mjs` clicks the cards of the built
extension with the browser's own mouse input and reads what happened.

```sh
node build.mjs                           # build/chrome
node tools/click-check/check.mjs         # every layout, ~5 min
node tools/click-check/check.mjs --layouts blocks,vertical
```

In Blocks, Big Blocks, Rows and List, normal and compact, on an open and on a saved window card, it
measures the spots that are not a tab, the name or an icon (the gaps between tiles and between action
icons, the card's padding, the title line next to the name, the free area after the last tile, the
actions line) and clicks each three ways: plain, with Shift held, with two tabs selected.

Wanted: with Shift or a selection nothing happens and the selection stays; a plain click acts only more
than 10 px from every tile and outside the row of action icons; the Restore icon of a saved window still
restores with tabs selected. It exits 1 when any check fails (2 when `build/chrome` is missing). Headless,
own profile, never a visible browser. Run it when the click handlers of `Window.tsx` or `Session.tsx`,
or the spacing of the cards, change.
