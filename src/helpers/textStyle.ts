"use strict";

// The text settings (#99): how large the popup's text is and whether plain
// text is bold. Like the theme they are attributes on the root element,
// <html data-text-size="…" data-text-weight="…">, which css/base/tokens.css
// turns into --tmp-font-size (a factor every text size is multiplied by) and
// --tmp-font-weight (the weight of plain text). Being on <html> they are there
// before <body> is parsed, so popup.tsx can apply the cached values for the
// very first frame.
//
// Only text follows them: tiles, favicons, buttons and the popup itself keep
// their size. readTextSize() and readTextWeight() are pure
// (tests/textStyle.test.ts).

export const TEXT_SIZES = ["x-small", "small", "normal", "large", "x-large"] as const;
export type TextSize = typeof TEXT_SIZES[number];
export const TEXT_WEIGHTS = ["normal", "bold"] as const;
export type TextWeight = typeof TEXT_WEIGHTS[number];

// the stored value; missing or unknown is "normal"
export function readTextSize(value : unknown) : TextSize {
	return (TEXT_SIZES as readonly unknown[]).includes(value) ? value as TextSize : "normal";
}
export function readTextWeight(value : unknown) : TextWeight {
	return (TEXT_WEIGHTS as readonly unknown[]).includes(value) ? value as TextWeight : "normal";
}

// Sets the page's text size and weight. "normal" takes the attribute away, so
// a page that never calls this and one set to normal are the same page.
export function applyTextStyle(size : unknown, weight : unknown) {
	const data = document.documentElement.dataset;
	const s = readTextSize(size), w = readTextWeight(weight);
	if (s === "normal") delete data.textSize; else data.textSize = s;
	if (w === "normal") delete data.textWeight; else data.textWeight = w;
}
