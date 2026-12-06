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
const numberField = read("src/popup/views/options/NumberOption.tsx");

test("store() saves through OptionWrites (rollback, ../tests/optionWrites.test.ts) and shows an error notice when the write is refused", () => {
	const body = options.slice(options.indexOf("async store<"), options.indexOf("// Flips an on/off setting"));
	assert.ok(body.includes("optionWrites.write(key, value, this.props[key], show,"));
	assert.ok(body.includes("catch (err)"));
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
	assert.ok(notice.includes("this.props.onGone?.(noticeHadFocus("));
	assert.equal(manager.split("onGone={this.noticeGone}").length - 1, 2);
	// right after the notice left the page, not after focusRoot()'s 500 ms boot delay
	const gone = manager.slice(manager.indexOf("noticeGone = (hadFocus"), manager.indexOf("focusRoot() {"));
	assert.ok(gone.includes("queueMicrotask("));
	assert.ok(gone.includes("this.rootRef.current?.focus()"));
	assert.ok(!gone.includes("focusRoot"));
});

test("the freshness timer is armed after a render and cleared on unmount", () => {
	assert.ok(manager.includes("nextFreshChange("));
	assert.ok(manager.includes("this.armFreshTimer();\n\t\tthis.syncMasonry();"));
	assert.ok(manager.includes("new FreshTimer(() => this.forceUpdate())"));
	assert.match(manager, /componentWillUnmount\(\) \{\n\t\tthis\.freshTimer\.clear\(\);/);
});

// The behaviour sits in pure helpers with their own tests (optionWrites,
// numberField draftAfterValue, notices noticeHadFocus); these check the wiring.
test("the open mode and the header's theme button save through the same writes and report a refused save", () => {
	const mode = options.slice(options.indexOf("changeOpenMode = async"), options.indexOf("toggleSessions = async"));
	assert.ok(mode.includes('optionWrites.write("openMode", values, shown, show,'));
	// both stored switches as parts of the one save (echoes per storage key)
	assert.ok(mode.includes("parts: (v : unknown) => ({ ...(v as typeof values) })"));
	assert.ok(mode.includes("browser.storage.local.set(v as typeof values), pair)) return;"));
	assert.ok(mode.includes('refusedText("save the setting", err)'));
	assert.ok(!mode.includes("await browser.storage.local.set(values)"));
	const cycle = manager.slice(manager.indexOf("cycleTheme = async"), manager.indexOf("update = async"));
	assert.ok(cycle.includes('optionWrites.write("theme", theme, this.state.theme, show,'));
	assert.ok(cycle.includes('refusedText("save the setting", err)'));
});

test("a number field drops its draft when the value changes from outside", () => {
	assert.ok(numberField.includes("fieldAfterValue({ seen, draft }, value, boundsOf(min, max))"));
});

test("a notice reports the focus also when the page's focused element is inside it", () => {
	assert.ok(notice.includes("noticeHadFocus(this.focused, this.root.current, document.activeElement)"));
	assert.ok(notice.includes("ref={this.root}"));
});
test("the layout button and the filter switch save through the same writes and report a refused save", () => {
	for (const [start, end, key] of [["changelayout = async", "\n\t}\n", '"layout"'], ["toggleFilterMismatchedTabs = async", "\n\t}\n", '"filter-tabs"']]) {
		const from = manager.indexOf(start);
		const body = manager.slice(from, manager.indexOf(end, from));
		assert.ok(body.includes("optionWrites.write(" + key), start);
		assert.ok(body.includes('refusedText("save the setting", err)'), start);
		assert.ok(!/await saveSetting\(/.test(body.replace(/\(v\) => saveSetting\(/g, "")), start);
	}
});

test("this page's own older storage echoes are skipped (followedSettings, tests/optionWrites.test.ts)", () => {
	const from = manager.indexOf("private readonly onStorageChanged");
	const body = manager.slice(from, manager.indexOf("constructor(props", from));
	assert.ok(body.includes("followedSettings(changes, keys, optionWrites)"));
});

test("no text still calls system.display optional or asks for it from the switch", () => {
	for (const f of ["store/privacy.md", "store/description.txt", "documentation.html", "src/popup/views/TabOptions.tsx"]) {
		const text = read(f);
		assert.ok(!/system\.display` \| optional_permissions/.test(text), f);
		assert.ok(!text.includes("asks the browser for the monitor permission"), f);
		assert.ok(!text.includes("have to be turned on here first"), f);
	}
});
test("the freshness timer runs in the List view only", () => {
	const from = manager.indexOf("private armFreshTimer()");
	const body = manager.slice(from, manager.indexOf("\n\t}\n", from));
	assert.match(body, /if \(this\.state\.layout !== LAYOUT\.list\) \{\n\t\t\tthis\.freshTimer\.clear\(\);\n\t\t\treturn;/);
});

test("the list takes the focus back through listTakesFocus", () => {
	assert.ok(manager.includes("listTakesFocus(hadFocus, document.activeElement, document.body)"));
});