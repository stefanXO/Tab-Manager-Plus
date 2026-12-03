"use strict";

// Unit tests for the icon of a tab in a private window on Chrome
// (src/popup/privateIcon.ts, issue #308).
// Run with: npm test  (== node --test tests/)

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { privateIcon } from "../src/popup/privateIcon.ts";

describe("privateIcon", () => {
	test("a private tab shows the icon it carries", () => {
		assert.equal(privateIcon({ incognito: true, favIconUrl: "https://example.com/favicon.ico" }), "https://example.com/favicon.ico");
		assert.equal(privateIcon({ incognito: true, favIconUrl: "data:image/png;base64,AAAA" }), "data:image/png;base64,AAAA");
	});
	test("a tab of a normal window goes by the browser's cache", () => {
		assert.equal(privateIcon({ incognito: false, favIconUrl: "https://example.com/favicon.ico" }), "");
		assert.equal(privateIcon({ favIconUrl: "https://example.com/favicon.ico" }), "");
	});
	test("a private tab without an icon of its own, or with a browser one, too", () => {
		assert.equal(privateIcon({ incognito: true }), "");
		assert.equal(privateIcon({ incognito: true, favIconUrl: "" }), "");
		assert.equal(privateIcon({ incognito: true, favIconUrl: "chrome://theme/IDR_EXTENSIONS_FAVICON" }), "");
	});
});
