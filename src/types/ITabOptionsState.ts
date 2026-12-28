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
	showMonitors? : ShowMonitors;
	// "Show tab groups": the browser lists the permission as optional, and it is granted
	groupsOptional? : boolean;
	groupAccess? : boolean;
	// the extension's commands and their current keys (unknown until read)
	shortcuts? : Shortcut[];
}
