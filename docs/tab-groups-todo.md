# Tab groups: what is not done yet

Done: groups are shown, with a header (collapse, rename, recolor, ungroup, add the selected tabs), a bar in the list and a box around the tiles; saved windows remember their groups and restoring regroups, in the restored window; a tab dropped between two tabs of a group joins it, and so does a saved tab opened there; a saved tab moved to another saved window leaves its group behind. In Chrome and Edge the tab groups are an optional permission, turned on with "Show tab groups" in the options. `tools/group-check` checks all of it in a real browser.

Still to do:

- [ ] **Keyboard.** The header's buttons take Tab and Enter, but the arrow-key walk through the tabs skips the headers.
- [ ] **Saved windows do not show their groups.** A saved window remembers them and restores them, but its card lists the tabs without a header or a color.
