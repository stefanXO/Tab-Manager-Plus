"use strict";

// While the icon's popup shows, the icon's hover title is left empty, so the
// browser's own hover card over the icon is one line (the extension's name)
// instead of the stats lines, which lay over the popup's top right corner
// when the mouse stayed on the icon after the click (#258). The popup tells
// the worker that it shows by holding a port with this name open; the port
// closing is the only sign a closing popup gives reliably.
export const POPUP_PORT = "action-popup";

export interface HeldPort {
	onDisconnect : { addListener(listener : () => void) : void };
}

// Holds the port open for as long as the page lives. A worker that the
// browser put to sleep closes the port; connecting again wakes it, and the
// new worker learns that the popup still shows. `wait` keeps a connect that
// fails at once (the extension was reloaded under the popup) from spinning.
export function holdPopupPort(connect : () => HeldPort, wait : (again : () => void) => void = (again) => { setTimeout(again, 250); }) : void {
	let port : HeldPort;
	try {
		port = connect();
	} catch (e) {
		return;
	}
	port.onDisconnect.addListener(() => wait(() => holdPopupPort(connect, wait)));
}
