"use strict";

// Unit tests for the CSS url() value of a favicon address (src/popup/cssUrl.ts).
// Run with: npm test  (== node --test tests/)

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { cssUrl } from "../src/popup/cssUrl.ts";

const BS = String.fromCharCode(92);

describe("cssUrl", () => {
	test("a plain address is quoted", () => {
		assert.equal(cssUrl("https://example.com/favicon.ico"), 'url("https://example.com/favicon.ico")');
	});
	test("a closing bracket stays inside the string: nothing after it is read as CSS", () => {
		const value = cssUrl("https://evil.example/a.png),url(https://evil.example/track");
		assert.equal(value, 'url("https://evil.example/a.png),url(https://evil.example/track")');
		// one quoted string from the first quote to the last
		assert.equal(value.slice(5, -2).includes('"'), false);
	});
	test("a quote, a backslash and line breaks are written as escapes", () => {
		assert.equal(cssUrl('a"b'), 'url("a' + BS + '22 b")');
		assert.equal(cssUrl("a" + BS + "b"), 'url("a' + BS + '5c b")');
		assert.equal(cssUrl("a\nb\rc\fd"), 'url("a' + BS + "a b" + BS + "d c" + BS + 'c d")');
	});
	test("a data: icon with brackets and spaces is kept whole", () => {
		const svg = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><path fill='rgb(1, 2, 3)' d='M0 0'/></svg>";
		assert.equal(cssUrl(svg), 'url("' + svg + '")');
	});
});
