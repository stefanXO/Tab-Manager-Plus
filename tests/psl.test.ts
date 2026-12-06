"use strict";

// Unit tests for scripts/psl.mjs, the generator of src/popup/psl.ts.
// Run with: npm test

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parse, collapse, pack, rulesFrom } from "../scripts/psl.mjs";

const LIST = `// ===BEGIN ICANN DOMAINS===
np
*.np
ck
*.ck
!www.ck
jp
kawasaki.jp
*.kawasaki.jp
!city.kawasaki.jp
// ===END ICANN DOMAINS===
// ===BEGIN PRIVATE DOMAINS===
*.replit.dev
*.teams.replit.dev
*.us-east-1.amazonaws.com
github.io
// ===END PRIVATE DOMAINS===
`;

describe("psl generator", () => {
	test("parse splits the sections", () => {
		const { icann, priv } = parse(LIST);
		assert.equal(icann.length, 9);
		assert.deepEqual(priv, ["*.replit.dev", "*.teams.replit.dev", "*.us-east-1.amazonaws.com", "github.io"]);
	});

	test("pack keeps bare wildcards as * and drops plain single labels", () => {
		const { icann } = parse(LIST);
		const packed = JSON.parse(pack(icann).replace(/,\n}$/, "\n}"));
		assert.deepEqual(packed, { ck: "!www *", jp: "!city.kawasaki *.kawasaki kawasaki", np: "*" });
	});

	test("a list without one of its sections stops the generator", () => {
		assert.doesNotThrow(() => rulesFrom(LIST));
		assert.throws(() => rulesFrom(LIST.replace("===BEGIN PRIVATE DOMAINS===", "===BEGIN OTHER===")), /PSL sections not found/);
		assert.throws(() => rulesFrom(LIST.replace("===BEGIN ICANN DOMAINS===", "===BEGIN OTHER===")), /PSL sections not found/);
	});

	test("pack stops on a single-label exception rule", () => {
		assert.throws(() => pack(["!np"]), /single-label exception rule: !np/);
	});

	test("collapse folds wildcards on and below a collapsed domain into the domain", () => {
		const rules = collapse(parse(LIST).priv);
		assert.ok(!rules.includes("*.replit.dev"));
		assert.ok(!rules.includes("*.teams.replit.dev"));
		assert.ok(!rules.includes("*.us-east-1.amazonaws.com"));
		assert.ok(rules.includes("replit.dev"));
		assert.ok(rules.includes("amazonaws.com"));
		assert.ok(rules.includes("github.io"));
	});
});
