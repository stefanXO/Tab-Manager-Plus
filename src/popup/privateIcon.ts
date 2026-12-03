"use strict";

// Chrome: which icon a tab of a private (incognito) window shows.
//
// The popup takes a tab's icon from the browser's favicon cache (the
// `_favicon` page of the extension), which answers by page address. That
// cache belongs to the normal profile: a site only ever opened in a private
// window is not in it, and its tab showed the blank page icon (issue #308).
// Such a tab carries its icon's address itself (tab.favIconUrl), as every
// tab does on Firefox, so that one is shown. Without one (a browser page, a
// tab still loading) the cache is asked as before.

export interface IconTab {
	incognito? : boolean;
	favIconUrl? : string;
}

export function privateIcon(tab : IconTab) : string {
	if (!tab.incognito || !tab.favIconUrl) return "";
	return /^(https?|data):/i.test(tab.favIconUrl) ? tab.favIconUrl : "";
}
