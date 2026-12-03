"use strict";

// An address as a CSS url() value, for a style the popup sets (a tile's
// favicon, --fav).
//
// The address can come from the page: a tab's favIconUrl is whatever its
// <link rel="icon"> names. Written unquoted, a ")" in it ended the url() and
// what followed was read as more CSS (a second image to load); a data: icon
// with a ")" in it simply broke. Quoted, only a quote, a backslash or a line
// break could end the string: those are written as CSS escapes.

const BACKSLASH = String.fromCharCode(92);

export function cssUrl(url : string) : string {
	let out = "";
	for (const c of url) {
		if (c === '"' || c === BACKSLASH || c === "\n" || c === "\r" || c === "\f") out += BACKSLASH + c.charCodeAt(0).toString(16) + " ";
		else out += c;
	}
	return 'url("' + out + '")';
}
