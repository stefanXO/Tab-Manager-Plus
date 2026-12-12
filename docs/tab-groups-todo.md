# Tab groups: what is not done yet

Tab groups are shown (a bar in the group's color on each grouped tab, the group's name in the hover card; Chrome and Edge only). Still to do:

- [ ] **Save and restore.** "Save this window for later" does not record the groups, and restoring a saved window does not rebuild them. Record each tab's group name and color when saving; after restoring, group the tabs again with `tabs.group` and `tabGroups.update`. The saved format must stay readable for sessions saved before.
- [ ] **Change groups from the popup.** Make, rename or ungroup a group, and drag a tab into or out of one.
- [ ] **Collapsed groups.** `TabGroupInfo.collapsed` is read but nothing shows it.
