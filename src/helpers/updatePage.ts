"use strict";

// When the "what's new" page (changelog.html?update) opens by itself: once,
// after an update that brings new features. Pure: the tests run it in Node.
//
// A release that changes the first or the second number of the version (7.0.3
// to 7.1.0, 6.2.1 to 7.1.0) has something to show; a patch release (7.1.0 to
// 7.1.1) only fixes things and opens nothing. Comparing the version that was
// installed with the one that runs now means no release has to be named here.

// [major, minor] of "7.1.0" (also "7.1" and "7.1.0.2", which a manifest
// allows), or null for anything else
function majorMinor(version : unknown) : [number, number] | null {
	if (typeof version !== "string") return null;
	const m = version.match(/^(\d{1,9})(?:\.(\d{1,9}))?(?:\.\d{1,9}){0,2}$/);
	if (!m) return null;
	return [Number(m[1]), Number(m[2] || 0)];
}

// `reason` and `previousVersion` are what runtime.onInstalled reports,
// `currentVersion` is the manifest's version. Only "update" counts: "install"
// has no previous version, and "chrome_update" / "browser_update" (the browser
// itself was updated) and "shared_module_update" are not our release. A
// reloaded unpacked or temporary extension reports "update" with the version
// it already had, which is no step either; nor is a downgrade, or a previous
// version that is missing or cannot be read.
export function opensUpdatePage(reason : unknown, previousVersion : unknown, currentVersion : unknown) : boolean {
	if (reason !== "update") return false;
	const from = majorMinor(previousVersion);
	const to = majorMinor(currentVersion);
	if (!from || !to) return false;
	return to[0] > from[0] || (to[0] === from[0] && to[1] > from[1]);
}
