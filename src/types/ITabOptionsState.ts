import type {ShowMonitors} from "@helpers/monitors";
import type {Shortcut} from "@helpers/shortcuts";

export interface ITabOptionsState {
	// Firefox: whether the extension may run in private windows (unknown until read)
	incognitoAllowed? : boolean;
	// "Copy to clipboard" of the debug export was just done (shows "Copied" for a moment)
	debugCopied? : boolean;
	// Chrome: "Show all monitors" is on (setting not "off" and the optional
	// system.display permission granted), and the setting itself
	monitorAccess? : boolean;
	// the manifest lists tabGroups as an optional permission (Chrome, Edge)
	groupsOptional? : boolean;
	// and the browser has granted it: the "Show tab groups" switch
	groupAccess? : boolean;
	showMonitors? : ShowMonitors;
	// the extension's commands and their current keys (unknown until read)
	shortcuts? : Shortcut[];
}
