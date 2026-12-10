// Regenerates the release list inside changelog.html from CHANGELOG.md, or
// verifies it is up to date with --check.
//
//   node scripts/changelog.mjs          write
//   node scripts/changelog.mjs --check  exit 1 if changelog.html is stale (CI)
//
// changelog.html carries markers around the generated region, inside the
// <div class="toggle-box"> that follows <h3>What's new</h3>:
//   <!-- CHANGELOG -->...generated...<!-- /CHANGELOG -->
// A missing marker is an error, so the file can never silently drift.
// Everything outside the markers is written by hand in changelog.html itself
// (the update banner, the links, the licenses); its version numbers are filled
// by scripts/sync-version.mjs.
//
// A clip is a line of its own under a subsection heading (or the version
// heading), an image link to a webm:
//   ![Layouts, badges and the theme button](features/7.0.0/look.webm)
// On GitHub that shows as an image link; here it becomes a <figure class="clip">
// with a silent looping <video> (webm and mp4 sources, jpg poster, same name).
// src/popup/changelog.ts plays it only while it is on screen.

import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ISSUE_URL = "https://github.com/stefanXO/Tab-Manager-Plus/issues/";
const H = "\t\t\t\t\t\t"; // indentation for <h3>/<h4>/<ul>
const LI = "\t\t\t\t\t\t\t"; // indentation for <li>

const VERSION_RE = /^(\d+\.\d+\.\d+)(?: \((\d{4}-\d{2}-\d{2})\))?$/;
const UNDERLINE_RE = /^=+$/;

// ---- inline markdown -> html -------------------------------------------

export function escapeHtml(text) {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Escapes text for a double-quoted html attribute. */
export function escapeAttr(text) {
	return escapeHtml(text).replace(/"/g, "&quot;");
}

export function inlineHtml(text) {
	return text
		.split(/(`[^`]+`)/)
		.map((part) => {
			if (part.length >= 2 && part.startsWith("`") && part.endsWith("`")) {
				return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
			}
			return escapeHtml(part).replace(
				/#(\d{2,4})\b/g,
				(m, num) => `<a href="${ISSUE_URL}${num}" target="_blank" rel="noopener">#${num}</a>`,
			);
		})
		.join("");
}

// ---- clips -------------------------------------------------------------------

// ![alt](features/<folder>/<name>.webm): only webm files inside features/
const CLIP_RE = /^!\[([^\]]*)\]\((features\/[\w.-]+(?:\/[\w.-]+)*\.webm)\)$/;

/** Renders the <figure> of a clip line, or null if the line is not one. */
export function clipHtml(line) {
	const m = line.trim().match(CLIP_RE);
	if (!m) return null;
	const [, alt, webm] = m;
	const base = webm.slice(0, -".webm".length);
	return (
		`<figure class="clip"><video muted loop playsinline preload="none" poster="${base}.jpg" aria-label="${escapeAttr(alt)}">` +
		`<source src="${webm}" type="video/webm"></video></figure>`
	);
}

// A clip may come in two versions, one per browser: <name>.webm and
// <name>-firefox.webm, one line each under the same heading. The Firefox
// one gets the class only-firefox and its partner only-chrome, the classes
// the page already hides the other browser's lines with (changelog.css), so
// each browser shows the clip that looks like it. A clip without a partner
// is for both.
export function clipsPerBrowser(clips) {
	const src = (html) => (html.match(/<source src="([^"]+)\.webm"/) || [])[1] || "";
	const firefox = new Set(clips.map(src).filter((s) => s.endsWith("-firefox")));
	return clips.map((html) => {
		const s = src(html);
		if (firefox.has(s)) return html.replace('<figure class="clip">', '<figure class="clip only-firefox">');
		if (firefox.has(s + "-firefox")) return html.replace('<figure class="clip">', '<figure class="clip only-chrome">');
		return html;
	});
}

// ---- markdown parsing ----------------------------------------------------

function parseBlocks(markdown) {
	const lines = markdown.replace(/\r\n/g, "\n").split("\n");

	const headings = [];
	for (let i = 0; i < lines.length - 1; i++) {
		const m = lines[i].match(VERSION_RE);
		if (m && UNDERLINE_RE.test(lines[i + 1])) {
			headings.push({ line: i, version: m[1], date: m[2] });
		}
	}

	return headings.map((h, k) => {
		const start = h.line + 2;
		const end = k + 1 < headings.length ? headings[k + 1].line : lines.length;
		return { version: h.version, date: h.date, groups: parseGroups(lines.slice(start, end)) };
	});
}

function parseGroups(contentLines) {
	const groups = [];
	let current = null;

	for (const raw of contentLines) {
		if (raw.trim() === "") continue; // blank lines are just separators, never meaningful

		const clip = clipHtml(raw);
		if (clip) {
			if (!current) {
				current = { heading: null, bullets: [], clips: [] };
				groups.push(current);
			}
			current.clips.push(clip);
			continue;
		}

		if (/^\s/.test(raw)) {
			// continuation of the previous bullet's wrapped text
			if (current && current.bullets.length) {
				current.bullets[current.bullets.length - 1] += " " + raw.trim();
			}
			continue;
		}

		if (raw.startsWith("- ")) {
			if (!current) {
				current = { heading: null, bullets: [], clips: [] };
				groups.push(current);
			}
			current.bullets.push(raw.slice(2).trim());
		} else {
			current = { heading: raw.trim(), bullets: [], clips: [] };
			groups.push(current);
		}
	}

	return groups;
}

// ---- rendering -------------------------------------------------------------

const ONE_LINE = 140; // bullets up to this many visible characters are not wrapped
const WRAP = 80; // otherwise wrap at this many visible characters; tags don't count

function visibleLength(html) {
	return html.replace(/<[^>]*>/g, "").replace(/&[a-z]+;/g, "_").length;
}

/** Word-wraps an html string at spaces outside tags, by visible length. */
export function wrapHtml(html, width = WRAP) {
	const words = html.match(/(?:<[^>]*>|[^\s<])+/g) ?? [];
	const lines = [];
	let line = "";
	for (const word of words) {
		if (line && visibleLength(line) + 1 + visibleLength(word) > width) {
			lines.push(line);
			line = word;
		} else {
			line = line ? `${line} ${word}` : word;
		}
	}
	if (line) lines.push(line);
	return lines;
}

// Trailing issue references: "(#12)", "(#12, #34)" or "#12 #34".
const TRAILING_ISSUES_RE = /\s+(\(#\d+(?:,\s*#\d+)*\)|#\d+(?:[\s,]+#\d+)*)$/;

// The text before any trailing issue links stays on one line up to ONE_LINE
// visible characters; a longer text wraps at WRAP, continuing one tab deeper.
// Trailing issue links stay inline if the whole bullet fits in WRAP, otherwise
// they go on their own line, followed by the closing </li> on its own line.
function renderBullet(bullet) {
	const m = bullet.match(TRAILING_ISSUES_RE);
	const html = inlineHtml(bullet);
	if (visibleLength(html) <= (m ? WRAP : ONE_LINE)) return `${LI}<li>${html}</li>`;

	const text = inlineHtml(m ? bullet.slice(0, m.index) : bullet);
	const lines = visibleLength(text) <= ONE_LINE ? [text] : wrapHtml(text);
	const [first, ...rest] = lines;
	const out = [`${LI}<li>${first}`, ...rest.map((l) => `${LI}\t${l}`)];
	if (m) out.push(`${LI}\t${inlineHtml(m[1])}`, `${LI}</li>`);
	else out[out.length - 1] += "</li>";
	return out.join("\n");
}

// The id of a subsection heading, so a link can jump to it (the update banner
// at the top of changelog.html does): "Your Tabs In Their Own Window" of 7.1.0
// is #v7.1.0-your-tabs-in-their-own-window. The version is part of it because
// headings such as "Fixes" repeat from release to release.
export function headingId(version, heading) {
	const slug = heading.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
	return `v${version}-${slug}`;
}

function renderBlock({ version, date, groups }) {
	const lines = [
		date
			? `${H}<h3>${version} <time datetime="${date}" title="${date}"></time></h3>`
			: `${H}<h3>${version}</h3>`,
	];

	for (const group of groups) {
		if (group.bullets.length === 0) continue; // empty groups produce nothing, clips included
		if (group.heading) lines.push(`${H}<h4 id="${headingId(version, group.heading)}">${inlineHtml(group.heading)}</h4>`);
		for (const clip of clipsPerBrowser(group.clips)) lines.push(`${H}${clip}`);
		lines.push(`${H}<ul>`);
		for (const bullet of group.bullets) lines.push(renderBullet(bullet));
		lines.push(`${H}</ul>`);
	}

	return lines.join("\n");
}

/** Renders the html fragment that belongs between the CHANGELOG markers. */
export function renderChangelog(markdown) {
	const body = parseBlocks(markdown).map(renderBlock).join("\n\n");
	return `\n\n${body}\n\n`;
}

function countVersions(markdown) {
	return parseBlocks(markdown).length;
}

// ---- CLI ---------------------------------------------------------------

function main() {
	const check = process.argv.includes("--check");

	const markdown = readFileSync("CHANGELOG.md", "utf8");
	const html = readFileSync("changelog.html", "utf8");

	const markerRe = /<!-- CHANGELOG -->([\s\S]*?)<!-- \/CHANGELOG -->/;
	const match = html.match(markerRe);
	if (!match) {
		console.error(
			"changelog.html: no <!-- CHANGELOG --> ... <!-- /CHANGELOG --> markers found; " +
				"add them around the generated region inside the toggle-box div",
		);
		process.exit(1);
	}

	const inner = renderChangelog(markdown);
	const after = html.slice(0, match.index) + `<!-- CHANGELOG -->${inner}<!-- /CHANGELOG -->` + html.slice(match.index + match[0].length);

	if (check) {
		if (after !== html) {
			console.error("changelog.html: out of date, run `npm run changelog`");
			process.exit(1);
		}
		console.log("changelog.html up to date");
		return;
	}

	if (after === html) {
		console.log("changelog.html unchanged");
		return;
	}

	writeFileSync("changelog.html", after);
	console.log(`changelog.html: ${countVersions(markdown)} versions`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main();
}
