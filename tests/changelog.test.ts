import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clipHtml, clipsPerBrowser, headingId, inlineHtml, renderChangelog, wrapHtml } from "../scripts/changelog.mjs";

// ---------------------------------------------------------------------------
// inlineHtml
// ---------------------------------------------------------------------------

describe("inlineHtml", () => {
	test("escapes &", () => {
		assert.equal(inlineHtml("a & b"), "a &amp; b");
	});

	test("escapes <", () => {
		assert.equal(inlineHtml("a < b"), "a &lt; b");
	});

	test("escapes >", () => {
		assert.equal(inlineHtml("a > b"), "a &gt; b");
	});

	test("leaves double quotes untouched", () => {
		assert.equal(inlineHtml('say "hi"'), 'say "hi"');
	});

	test("leaves single quotes untouched", () => {
		assert.equal(inlineHtml("its' own tab"), "its' own tab");
	});

	test("wraps `code` spans in <code>", () => {
		assert.equal(inlineHtml("use `t:word` here"), "use <code>t:word</code> here");
	});

	test("escapes html special chars inside a code span", () => {
		assert.equal(inlineHtml("`a < b`"), "<code>a &lt; b</code>");
	});

	test("links a #123 issue reference", () => {
		assert.equal(
			inlineHtml("fixed #123"),
			'fixed <a href="https://github.com/stefanXO/Tab-Manager-Plus/issues/123" target="_blank" rel="noopener">#123</a>',
		);
	});

	test("links a 2-digit issue reference", () => {
		assert.equal(
			inlineHtml("#12"),
			'<a href="https://github.com/stefanXO/Tab-Manager-Plus/issues/12" target="_blank" rel="noopener">#12</a>',
		);
	});

	test("links multiple issue references without double-linking", () => {
		assert.equal(
			inlineHtml("#100, #200"),
			'<a href="https://github.com/stefanXO/Tab-Manager-Plus/issues/100" target="_blank" rel="noopener">#100</a>, ' +
				'<a href="https://github.com/stefanXO/Tab-Manager-Plus/issues/200" target="_blank" rel="noopener">#200</a>',
		);
	});

	test("a bare # with no digits is not linked", () => {
		assert.equal(inlineHtml("c# is a language"), "c# is a language");
	});

	test("a 5-digit number is NOT linked", () => {
		assert.equal(inlineHtml("issue #12345"), "issue #12345");
	});

	test("a 1-digit number is NOT linked", () => {
		assert.equal(inlineHtml("room #1"), "room #1");
	});

	test("combines escaping, code and issue links in one string", () => {
		assert.equal(
			inlineHtml("Search with `t:word` (#224) & more"),
			'Search with <code>t:word</code> (<a href="https://github.com/stefanXO/Tab-Manager-Plus/issues/224" target="_blank" rel="noopener">#224</a>) &amp; more',
		);
	});
});

// ---------------------------------------------------------------------------
// renderChangelog
// ---------------------------------------------------------------------------

describe("renderChangelog", () => {
	test("dated version heading includes a <time> element", () => {
		const md = "6.0.0 (2024-10-01)\n=====\n- one\n";
		const html = renderChangelog(md);
		assert.match(html, /<h3>6\.0\.0 <time datetime="2024-10-01" title="2024-10-01"><\/time><\/h3>/);
	});

	test("undated version heading has no <time> element", () => {
		const md = "7.0.0\n=====\n- one\n";
		const html = renderChangelog(md);
		assert.match(html, /<h3>7\.0\.0<\/h3>/);
		assert.doesNotMatch(html, /<time/);
	});

	test("block without groups renders a single <h3> + <ul>", () => {
		const md = "1.0.0\n=====\n- first\n- second\n";
		const html = renderChangelog(md);
		assert.match(html, /<h3>1\.0\.0<\/h3>\n\t{6}<ul>\n\t{7}<li>first<\/li>\n\t{7}<li>second<\/li>\n\t{6}<\/ul>/);
	});

	test("block with groups renders an <h4> + <ul> per group", () => {
		const md = "1.0.0\n=====\nGroup A\n- a1\n- a2\nGroup B\n- b1\n";
		const html = renderChangelog(md);
		assert.match(html, /<h4 id="v1\.0\.0-group-a">Group A<\/h4>\n\t{6}<ul>\n\t{7}<li>a1<\/li>\n\t{7}<li>a2<\/li>\n\t{6}<\/ul>/);
		assert.match(html, /<h4 id="v1\.0\.0-group-b">Group B<\/h4>\n\t{6}<ul>\n\t{7}<li>b1<\/li>\n\t{6}<\/ul>/);
	});

	test("bullets before the first group heading go in an <h4>-less <ul>", () => {
		const md = "1.0.0\n=====\n- ungrouped\nGroup A\n- a1\n";
		const html = renderChangelog(md);
		const ulIndex = html.indexOf("<ul>");
		const h4Index = html.indexOf("<h4");
		assert.ok(ulIndex !== -1 && ulIndex < h4Index, "the ungrouped <ul> must come before the first <h4>");
		assert.match(html, /<ul>\n\t{7}<li>ungrouped<\/li>\n\t{6}<\/ul>/);
	});

	test("empty groups (a heading with no bullets) are skipped", () => {
		const md = "1.0.0\n=====\nEmpty Group\nGroup A\n- a1\n";
		const html = renderChangelog(md);
		assert.doesNotMatch(html, /Empty Group/);
		assert.match(html, /<h4 id="[^"]+">Group A<\/h4>/);
	});

	test("renders two blocks in file order, separated by a blank line", () => {
		const md = "2.0.0\n=====\n- two\n\n1.0.0\n=====\n- one\n";
		const html = renderChangelog(md);
		const idx2 = html.indexOf("2.0.0");
		const idx1 = html.indexOf("1.0.0");
		assert.ok(idx2 !== -1 && idx1 !== -1 && idx2 < idx1);
	});

	test("a wrapped bullet continuation line is joined onto the bullet", () => {
		const md = "1.0.0\n=====\n- first line\n  continued text\n";
		const html = renderChangelog(md);
		assert.match(html, /<li>first line continued text<\/li>/);
	});

	test("a blank line right after the underline is tolerated", () => {
		const md = "1.0.0\n=====\n\n- one\n";
		const html = renderChangelog(md);
		assert.match(html, /<li>one<\/li>/);
	});

	test("exact whitespace of one small dated block", () => {
		const md = "1.2.3 (2020-01-01)\n=====\n- only bullet\n";
		const html = renderChangelog(md);
		assert.equal(
			html,
			"\n\n" +
				'\t\t\t\t\t\t<h3>1.2.3 <time datetime="2020-01-01" title="2020-01-01"></time></h3>\n' +
				"\t\t\t\t\t\t<ul>\n" +
				"\t\t\t\t\t\t\t<li>only bullet</li>\n" +
				"\t\t\t\t\t\t</ul>\n\n",
		);
	});
});

// ---------------------------------------------------------------------------
// wrapHtml
// ---------------------------------------------------------------------------

describe("wrapHtml", () => {
	test("breaks at the last space that keeps the line within the width", () => {
		assert.deepEqual(wrapHtml("aaa bbb ccc", 7), ["aaa bbb", "ccc"]);
	});

	test("tags don't count toward the width and are never split", () => {
		const link = '<a href="x y" target="_blank">#12</a>';
		assert.deepEqual(wrapHtml(`aaa ${link} bbb`, 8), [`aaa ${link}`, "bbb"]);
	});

	test("a long bullet wraps one tab deeper with </li> at the end of the last line", () => {
		const md = "1.0.0\n=====\n- " + "word ".repeat(30).trim() + "\n";
		const html = renderChangelog(md);
		assert.match(html, /\t{7}<li>word[^\n]*\n\t{8}word[^\n]*word<\/li>\n/);
	});

	test("trailing issue links of a wrapped bullet get their own line", () => {
		const md = "1.0.0\n=====\n- " + "word ".repeat(30).trim() + " (#12, #34)\n";
		const html = renderChangelog(md);
		assert.match(html, /\n\t{8}word[^\n]*word\n\t{8}\(<a [^\n]*>#12<\/a>, <a [^\n]*>#34<\/a>\)\n\t{7}<\/li>/);
	});

	test("a bullet up to 120 visible characters stays on one line", () => {
		const text = "word ".repeat(24).trim(); // 119 chars
		const html = renderChangelog(`1.0.0\n=====\n- ${text}\n`);
		assert.match(html, new RegExp(`<li>${text}</li>`));
	});

	test("text up to 120 characters stays on one line with trailing links on the next", () => {
		const text = "word ".repeat(20).trim(); // 99 chars
		const html = renderChangelog(`1.0.0\n=====\n- ${text} #12\n`);
		assert.match(html, new RegExp(`<li>${text}\\n\\t{8}<a [^>]*>#12</a>\\n\\t{7}</li>`));
	});

	test("trailing issue links stay inline on a short bullet", () => {
		const html = renderChangelog("1.0.0\n=====\n- short fix #12\n");
		assert.match(html, /<li>short fix <a [^>]*>#12<\/a><\/li>/);
	});
});

// ---------------------------------------------------------------------------
// clips
// ---------------------------------------------------------------------------

describe("clips", () => {
	const FIGURE =
		'<figure class="clip"><video muted loop playsinline preload="none" poster="features/7.0.0/saved.jpg" aria-label="Saved windows">' +
		'<source src="features/7.0.0/saved.webm" type="video/webm"></video></figure>';

	test("clipHtml renders the figure, deriving the poster from the webm path", () => {
		assert.equal(clipHtml("![Saved windows](features/7.0.0/saved.webm)"), FIGURE);
	});

	test("clipHtml escapes the alt text", () => {
		const html = clipHtml('![A "quoted" <b> & more](features/7.0.0/saved.webm)');
		assert.match(html, /aria-label="A &quot;quoted&quot; &lt;b&gt; &amp; more"/);
	});

	test("clipHtml only accepts a webm inside features/", () => {
		assert.equal(clipHtml("![x](features/7.0.0/saved.mp4)"), null);
		assert.equal(clipHtml("![x](images/saved.webm)"), null);
		assert.equal(clipHtml("![x](https://example.com/features/saved.webm)"), null);
		assert.equal(clipHtml('![x](features/7.0.0/a" onerror="x.webm)'), null);
		assert.equal(clipHtml("Group A"), null);
		assert.equal(clipHtml("- ![x](features/7.0.0/saved.webm)"), null);
	});

	test("a clip with a -firefox partner: one for each browser, a clip without one for both", () => {
		const chrome = clipHtml("![Pop out](features/7.1.0/popout.webm)");
		const firefox = clipHtml("![Pop out in Firefox](features/7.1.0/popout-firefox.webm)");
		const both = clipHtml("![Saved windows](features/7.0.0/saved.webm)");
		const out = clipsPerBrowser([chrome, firefox, both]);
		assert.match(out[0], /^<figure class="clip only-chrome">/);
		assert.match(out[1], /^<figure class="clip only-firefox">/);
		assert.equal(out[2], both);
		// a -firefox clip on its own is still only for Firefox
		assert.match(clipsPerBrowser([firefox])[0], /class="clip only-firefox"/);
		assert.deepEqual(clipsPerBrowser([]), []);
		const html = renderChangelog(["1.0.0", "=====", "Group A", "![Pop out](features/7.1.0/popout.webm)", "![Pop out in Firefox](features/7.1.0/popout-firefox.webm)", "- a1", ""].join("\n"));
		assert.equal(html.split('class="clip only-chrome"').length - 1, 1);
		assert.equal(html.split('class="clip only-firefox"').length - 1, 1);
	});

	test("a clip under a subsection heading renders between the <h4> and the <ul>", () => {
		const md = "1.0.0\n=====\nGroup A\n![Saved windows](features/7.0.0/saved.webm)\n- a1\nGroup B\n- b1\n";
		const html = renderChangelog(md);
		assert.ok(html.includes(`<h4 id="v1.0.0-group-a">Group A</h4>\n\t\t\t\t\t\t${FIGURE}\n\t\t\t\t\t\t<ul>\n\t\t\t\t\t\t\t<li>a1</li>`));
		assert.equal(html.split("<figure").length - 1, 1);
		assert.match(html, /<h4 id="[^"]+">Group B<\/h4>\n\t{6}<ul>/);
	});

	test("a clip directly under the version heading comes before the first <ul>", () => {
		const md = "1.0.0\n=====\n![Saved windows](features/7.0.0/saved.webm)\n- one\n";
		const html = renderChangelog(md);
		assert.ok(html.indexOf("<h3>1.0.0</h3>") < html.indexOf("<figure"));
		assert.ok(html.indexOf("<figure") < html.indexOf("<ul>"));
		assert.doesNotMatch(html, /<h4/);
	});

	test("a clip line is never mistaken for a subsection heading", () => {
		const md = "1.0.0\n=====\nGroup A\n![Saved windows](features/7.0.0/saved.webm)\n- a1\n";
		assert.doesNotMatch(renderChangelog(md), /<h4[^>]*>!\[/);
	});

	test("a subsection with a clip but no bullets renders nothing", () => {
		const md = "1.0.0\n=====\nEmpty\n![Saved windows](features/7.0.0/saved.webm)\nGroup A\n- a1\n";
		const html = renderChangelog(md);
		assert.doesNotMatch(html, /<figure/);
		assert.doesNotMatch(html, /Empty/);
	});

	test("the real CHANGELOG.md has the five 7.0.0 clips, each under its subsection", async () => {
		const { readFileSync } = await import("node:fs");
		const html = renderChangelog(readFileSync("CHANGELOG.md", "utf8"));
		for (const [heading, name] of [
			["A Brand New Look!", "look"],
			["Searching And Duplicates", "search"],
			["Saved Windows", "saved"],
			["Tab And Window Info", "info"],
			["Options", "options"],
		]) {
			assert.match(html, new RegExp(`<h4 id="[^"]+">${heading}</h4>\\n\\t{6}<figure class="clip">.*src="features/7\\.0\\.0/${name}\\.webm"`));
		}
	});
});

// ---------------------------------------------------------------------------
// subsection anchors, and the update banner that links to them
// ---------------------------------------------------------------------------

describe("subsection anchors", () => {
	test("the id is the version and the heading in lower case, words joined by dashes", () => {
		assert.equal(headingId("7.1.0", "Your Tabs In Their Own Window"), "v7.1.0-your-tabs-in-their-own-window");
		assert.equal(headingId("7.0.0", "A Brand New Look!"), "v7.0.0-a-brand-new-look");
	});

	test("the same heading in two versions gets two ids", () => {
		const html = renderChangelog("2.0.0\n=====\nFixes\n- b\n\n1.0.0\n=====\nFixes\n- a\n");
		assert.match(html, /<h4 id="v2\.0\.0-fixes">Fixes<\/h4>/);
		assert.match(html, /<h4 id="v1\.0\.0-fixes">Fixes<\/h4>/);
	});

	test("no id is used twice in the real changelog", () => {
		const ids = [...renderChangelog(readFileSync("CHANGELOG.md", "utf8")).matchAll(/<h4 id="([^"]+)"/g)].map((m) => m[1]);
		assert.ok(ids.length > 10);
		assert.equal(new Set(ids).size, ids.length);
	});
});

// The banner of changelog.html?update is written by hand in changelog.html: it
// names the big features of one release and jumps to their sections. Its
// version number is filled by scripts/sync-version.mjs, the features are not,
// so the next release with new features (the page opens for those, see
// src/helpers/updatePage.ts) must not ship with the old list.
describe("the update banner of changelog.html", () => {
	const html = readFileSync("changelog.html", "utf8");
	const banner = (html.match(/<div class="updated-banner" hidden>([\s\S]*?)\n\t{5}<\/div>/) || [])[1] || "";
	const jumps = [...banner.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
	const { version } = JSON.parse(readFileSync("package.json", "utf8"));

	test("starts hidden and links to two sections", () => {
		assert.ok(banner.length > 0, "banner not found");
		assert.equal(jumps.length, 2);
	});

	test("every jump lands on a heading of the page", () => {
		for (const id of jumps) assert.ok(html.includes(`<h4 id="${id}">`), `no heading with id ${id}`);
	});

	test("the jumps are to the release that is being shipped: rewrite the banner for a new major or minor version", () => {
		const release = version.split(".").slice(0, 2).join(".");
		for (const id of jumps) assert.ok(id.startsWith(`v${release}.`), `${id} is not a section of ${release}.x`);
	});

	test("says color, as the rest of the page", () => {
		assert.doesNotMatch(banner, /colour/i);
	});
});
