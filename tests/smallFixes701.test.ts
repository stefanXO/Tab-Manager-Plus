"use strict";

// Source-level checks (the components are not mounted in tests):
// a refused option save shows an error notice, and a notice that held the
// keyboard focus hands it back to the list when it goes.
// Run with: npm test  (== node --test tests/)

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p : string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const options = read("src/popup/views/TabOptions.tsx");
const notice = read("src/popup/views/Notice.tsx");
const manager = read("src/popup/views/TabManager.tsx");

test("store() rolls back and shows an error notice when the write is refused", () => {
	const body = options.slice(options.indexOf("async store<"), options.indexOf("// Flips an on/off setting"));
	assert.ok(body.includes("catch (err)"));
	assert.ok(body.includes("this.context.setSetting(key, before)"));
	assert.ok(body.includes('this.context.showError(refusedText("save the setting", err))'));
});

test("the switches that save by themselves report a refused write too", () => {
	for (const start of ["toggleMonitors = async", "toggleHide = async"]) {
		const from = options.indexOf(start);
		const body = options.slice(from, options.indexOf("\n\t}\n", from));
		assert.ok(body.includes("catch (err)"), start);
		assert.ok(body.includes('refusedText("save the setting", err)'), start);
	}
});

test("a notice that had the focus tells its owner when it goes, and the list takes the focus back", () => {
	assert.ok(notice.includes("this.props.onGone?.(this.focused)"));
	assert.equal(manager.split("onGone={this.noticeGone}").length - 1, 2);
	assert.match(manager, /noticeGone = \(hadFocus : boolean\) => \{\n\t\tif \(hadFocus\) this\.focusRoot\(\);/);
});

test("the freshness timer is armed after a render and cleared on unmount", () => {
	assert.ok(manager.includes("nextFreshChange("));
	assert.ok(manager.includes("this.armFreshTimer();\n\t\tthis.syncMasonry();"));
	assert.match(manager, /componentWillUnmount\(\) \{\n\t\tclearTimeout\(this\.freshTimer\);/);
});
