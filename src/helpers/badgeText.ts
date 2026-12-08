"use strict";

// The toolbar badge fits about 4 characters, so a big tab count is cut off.
// Up to 999 the number is shown as it is; 1000 to 9999 as one decimal ("1.6k");
// 10000 and more as whole thousands ("12k"). Always rounded down, so the badge
// never shows more tabs than there are. The exact number goes in the icon's hover title.

export const ICON_TITLE = "Tab Manager Plus";

export function badgeText(count : number) : string {
	if (count < 1000) return count + "";
	if (count < 10000) {
		const tenths = Math.floor(count / 100);
		const whole = Math.floor(tenths / 10);
		const decimal = tenths % 10;
		return decimal === 0 ? whole + "k" : whole + "." + decimal + "k";
	}
	return Math.floor(count / 1000) + "k";
}

export function badgeTitle(count : number) : string {
	return ICON_TITLE + ": " + count + (count === 1 ? " tab" : " tabs");
}
