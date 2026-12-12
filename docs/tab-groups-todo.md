# Tab groups: what is not done yet

Done: groups are shown, with a header (collapse, rename, recolor, ungroup, add the selected tabs), a bar in the list and a box around the tiles; saved windows remember their groups and restoring regroups; a tab dropped between two tabs of a group joins it. Still to do:

- [ ] **Saved tabs moved between saved windows.** A saved tab keeps its old group id; moved into another saved window it is no longer in a group there. Carry the group over (or drop the id) when a saved tab moves.
- [ ] **Saved tabs opened in an open window** (dragged from a saved window onto an open one) open ungrouped.
- [ ] **Collapsed groups** are only dimmed in the popup. Collapsing hides nothing there.
- [ ] **Keyboard.** The header's buttons take Tab and Enter, but the arrow-key walk through the tabs skips the headers.
