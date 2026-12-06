"use strict";

// The token a tab drag carries for a drop in another Tab Manager page
// (src/popup/dragToken.ts): kept with what the drag takes and when it started.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { dragTokenRecord, dragTokenAccepts, dragDataOf, DRAG_TOKEN_MAX_MS } from "../src/popup/dragToken.ts";

const ref = (sessionId : string, index : number) => ({ sessionId, index });
const kept = dragTokenRecord("t-1", "12,40", 1000);

describe("dragTokenAccepts", () => {
	test("the kept token with the same tabs, soon after the drag started: yes", () => {
		assert.equal(dragTokenAccepts(kept, "t-1", "12,40", 1500), true);
		assert.equal(dragTokenAccepts(kept, "t-1", "12,40", 1000 + DRAG_TOKEN_MAX_MS), true);
	});
	test("another token, or none: no", () => {
		assert.equal(dragTokenAccepts(kept, "t-2", "12,40", 1500), false);
		assert.equal(dragTokenAccepts(kept, undefined, "12,40", 1500), false);
		assert.equal(dragTokenAccepts(kept, "", "12,40", 1500), false);
	});
	test("the kept token with other tabs (a replay): no", () => {
		assert.equal(dragTokenAccepts(kept, "t-1", "12", 1500), false);
		assert.equal(dragTokenAccepts(kept, "t-1", "13,40", 1500), false);
	});
	test("too long after the drag started, or before it: no", () => {
		assert.equal(dragTokenAccepts(kept, "t-1", "12,40", 1001 + DRAG_TOKEN_MAX_MS), false);
		assert.equal(dragTokenAccepts(kept, "t-1", "12,40", 999), false);
	});
	test("nothing kept, or something else kept: no", () => {
		assert.equal(dragTokenAccepts(undefined, "t-1", "12,40", 1500), false);
		assert.equal(dragTokenAccepts("t-1", "t-1", "12,40", 1500), false);
		assert.equal(dragTokenAccepts({ token: "t-1", data: "12,40" }, "t-1", "12,40", 1500), false);
	});
});

describe("dragDataOf", () => {
	test("the same text the drag's own data has", () => {
		assert.equal(dragDataOf({ kind: "open", ids: [12, 40] }), "12,40");
		assert.equal(dragDataOf({ kind: "saved", refs: [ref("s1", 2), ref("s2", 0)] }), JSON.stringify([["s1", 2], ["s2", 0]]));
	});
});
