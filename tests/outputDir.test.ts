"use strict";

// The guard in front of every delete of the build scripts (scripts/outputDir.mjs):
// which folders may be emptied, and that nothing outside of them is ever touched.
// The folders deleted from here are throwaway ones under scratchpad/ (git-ignored),
// each a pretend repository. Run with: npm test  (== node --test tests/)

import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, parse, resolve } from "node:path";
import { REPO_ROOT, contentProblem, emptyOutputDir, emptyToolDir, outputDirProblem, removeFromOutputDir, toolDirProblem } from "../scripts/outputDir.mjs";

describe("outputDirProblem", () => {
	const root = resolve("/somewhere/repo");
	const chrome = join(root, "build", "chrome");

	test("the three output folders of the repository pass", () => {
		assert.equal(outputDirProblem("chrome", chrome, root), null);
		assert.equal(outputDirProblem("firefox", join(root, "build", "firefox"), root), null);
		assert.equal(outputDirProblem("release", join(root, "release"), root), null);
	});
	test("a name that is not on the list is refused, whatever the folder", () => {
		for (const name of ["edge", "", "..", ".", "build", "Chrome", root, chrome, "__proto__", "constructor", "toString", undefined, null, 1]) {
			assert.match(outputDirProblem(name, chrome, root), /is not an output folder \(chrome, firefox, release\)/, String(name));
		}
	});
	test("a folder outside the repository is refused", () => {
		for (const dir of [resolve("/somewhere/other/build/chrome"), resolve("/somewhere/repo-2/build/chrome"), resolve("/build/chrome")]) {
			assert.match(outputDirProblem("chrome", dir, root), /is not inside the repository/, dir);
		}
	});
	test("the repository, its parents, a drive and the home folder are refused", () => {
		assert.match(outputDirProblem("chrome", root, root), /is not inside the repository/);
		assert.match(outputDirProblem("chrome", dirname(root), root), /is not inside the repository/);
		assert.match(outputDirProblem("chrome", parse(root).root, root), /is a drive or the home folder/);
		assert.match(outputDirProblem("chrome", homedir(), root), /is a drive or the home folder/);
		assert.match(outputDirProblem("release", homedir(), dirname(homedir())), /is a drive or the home folder/);
	});
	test("another folder of the repository is refused, also one next to or inside the right one", () => {
		for (const below of ["build", "src", "release", "build/firefox", "build/chrome/dist", "build/chrome2", "node_modules"]) {
			assert.match(outputDirProblem("chrome", join(root, below), root), /is not .*build.chrome$/, below);
		}
		assert.match(outputDirProblem("release", chrome, root), /is not .*release$/);
	});
	test("a relative path is refused", () => {
		assert.match(outputDirProblem("chrome", join("build", "chrome"), root), /must be absolute paths/);
		assert.match(outputDirProblem("chrome", chrome, "."), /must be absolute paths/);
	});
});

describe("contentProblem", () => {
	/** Entries as readdir gives them: a name ending in / is a folder, any other a file. */
	const entries = (...names : string[]) => names.map((name) => ({ name: name.replace(/\/$/, ""), isFile: () => !name.endsWith("/") }));

	test("an empty folder is fine", () => {
		for (const name of ["chrome", "firefox", "release"]) assert.equal(contentProblem(name, []), null);
	});
	test("a build folder is known by its manifest", () => {
		assert.equal(contentProblem("chrome", entries("dist/", "manifest.json", "popup.html")), null);
		assert.match(contentProblem("chrome", entries("dist/", "popup.html")), /does not look like our output/);
		assert.match(contentProblem("firefox", entries("holiday.jpg")), /does not look like our output/);
	});
	test("a folder named like the manifest is not the manifest", () => {
		assert.match(contentProblem("chrome", entries("manifest.json/", "popup.html")), /does not look like our output/);
	});
	test("a release folder holds package files and nothing else", () => {
		assert.equal(contentProblem("release", entries("tab-manager-plus-7.1.0.chrome.zip", "tab-manager-plus-7.1.0.chrome.crx", "tab-manager-plus-7.1.0.firefox.xpi", "tab-manager-plus-7.0.0.source.zip")), null);
		assert.match(contentProblem("release", entries("tab-manager-plus-7.1.0.chrome.zip", "notes.txt")), /does not look like our output/);
		assert.match(contentProblem("release", entries("manifest.json")), /does not look like our output/);
		assert.match(contentProblem("release", entries("tab-manager-plus-7.1.0.chrome.zip", "tab-manager-plus-photos.zip/")), /does not look like our output/);
	});
	test("what a checkout holds is refused, manifest or not", () => {
		assert.match(contentProblem("chrome", entries("manifest.json", "package.json", "src/")), /holds package\.json, like a source folder/);
		assert.match(contentProblem("chrome", entries(".git/", "manifest.json")), /holds \.git, like a source folder/);
		assert.match(contentProblem("release", entries("node_modules/")), /holds node_modules, like a source folder/);
	});
	test("in any case of the letters", () => {
		assert.match(contentProblem("chrome", entries("manifest.json", "Package.json")), /holds Package\.json, like a source folder/);
		assert.match(contentProblem("chrome", entries("manifest.json", ".GIT/")), /holds \.GIT, like a source folder/);
		assert.match(contentProblem("firefox", entries("manifest.json", "Node_Modules/")), /holds Node_Modules, like a source folder/);
	});
});

describe("toolDirProblem", () => {
	const root = resolve("/somewhere/repo");
	const home = resolve("/home/me");

	test("a folder inside or outside the repository, or inside the home folder, passes", () => {
		for (const dir of [join(root, "_site"), join(root, "tools", "css-baseline", "baseline"), resolve("/tmp/candidate"), resolve("/somewhere/css-baseline-ref"), join(home, "shots")]) {
			assert.equal(toolDirProblem("shots", dir, root, home), null, dir);
		}
	});
	test("a kind that is not on the list is refused", () => {
		for (const kind of ["", "..", "chrome", "anything", "__proto__", "constructor", undefined, null]) {
			assert.match(toolDirProblem(kind, resolve("/tmp/candidate"), root, home), /is not a tool output \(site, shots, diff, report\)/, String(kind));
		}
	});
	test("a drive, and a folder with the repository or the home folder in it, are refused", () => {
		assert.match(toolDirProblem("site", parse(root).root, root, home), /is a drive/);
		assert.match(toolDirProblem("site", root, root, home), /holds the repository/);
		assert.match(toolDirProblem("site", dirname(root), root, home), /holds the repository/);
		assert.match(toolDirProblem("site", home, root, home), /holds the home folder/);
		assert.match(toolDirProblem("site", dirname(home), root, home), /holds the home folder/);
	});
	test("a relative path is refused", () => {
		assert.match(toolDirProblem("site", "_site", root, home), /must be absolute paths/);
	});
});

describe("emptyOutputDir", () => {
	mkdirSync(join(REPO_ROOT, "scratchpad"), { recursive: true });
	const base = mkdtempSync(join(REPO_ROOT, "scratchpad", "tmp-outputDir-"));
	after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

	let count = 0;
	/** A new pretend repository, and a folder next to it that nothing may touch. */
	function repo() {
		const root = join(base, `repo-${++count}`);
		const outside = join(base, `outside-${count}`);
		mkdirSync(root);
		mkdirSync(join(outside, "deep"), { recursive: true });
		writeFileSync(join(outside, "keep.txt"), "keep");
		writeFileSync(join(outside, "deep", "keep.txt"), "keep");
		return { root, outside, chrome: join(root, "build", "chrome") };
	}
	/** Writes the files (a name ending in / is a folder with one file) into `dir`. */
	function fill(dir : string, names : string[]) {
		mkdirSync(dir, { recursive: true });
		for (const name of names) {
			if (name.endsWith("/")) fill(join(dir, name), ["file.txt"]);
			else writeFileSync(join(dir, name), name);
		}
	}
	const untouched = (outside : string) => existsSync(join(outside, "keep.txt")) && existsSync(join(outside, "deep", "keep.txt"));

	test("creates a missing folder", () => {
		const { root, chrome } = repo();
		assert.equal(emptyOutputDir("chrome", chrome, root), chrome);
		assert.deepEqual(readdirSync(chrome), []);
	});
	test("empties a build folder and keeps the folder itself", () => {
		const { root, chrome } = repo();
		fill(chrome, ["manifest.json", "popup.html", "dist/", "images/"]);
		emptyOutputDir("chrome", chrome, root);
		assert.deepEqual(readdirSync(chrome), []);
	});
	test("empties a release folder of packages", () => {
		const { root } = repo();
		fill(join(root, "release"), ["tab-manager-plus-7.1.0.chrome.zip", "tab-manager-plus-7.1.0.firefox.xpi"]);
		emptyOutputDir("release", join(root, "release"), root);
		assert.deepEqual(readdirSync(join(root, "release")), []);
	});
	test("a folder without the manifest keeps its files", () => {
		const { root, chrome } = repo();
		fill(chrome, ["thesis.docx", "photos/"]);
		assert.throws(() => emptyOutputDir("chrome", chrome, root), /refusing to empty .*build.chrome: it does not look like our output/);
		assert.deepEqual(readdirSync(chrome).sort(), ["photos", "thesis.docx"]);
	});
	test("a folder named like the manifest, or like a package, keeps its files", () => {
		const { root, chrome } = repo();
		fill(chrome, ["manifest.json/", "thesis.docx"]);
		fill(join(root, "release"), ["tab-manager-plus-photos.zip/"]);
		assert.throws(() => emptyOutputDir("chrome", chrome, root), /does not look like our output/);
		assert.throws(() => emptyOutputDir("release", join(root, "release"), root), /does not look like our output/);
		assert.ok(existsSync(join(chrome, "manifest.json", "file.txt")) && existsSync(join(chrome, "thesis.docx")));
		assert.ok(existsSync(join(root, "release", "tab-manager-plus-photos.zip", "file.txt")));
	});
	test("a folder with a checkout further down keeps its files", () => {
		const { root, chrome } = repo();
		fill(chrome, ["manifest.json", "popup.html"]);
		fill(join(chrome, "images", "nested"), [".git/", "work.txt"]);
		assert.throws(() => emptyOutputDir("chrome", chrome, root), /refusing to empty .*build.chrome: it holds images.nested.\.git, like a source folder/);
		assert.ok(existsSync(join(chrome, "images", "nested", "work.txt")) && existsSync(join(chrome, "popup.html")));

		const other = repo();
		fill(other.chrome, ["manifest.json"]);
		fill(join(other.chrome, "dist"), ["Package.JSON"]);
		assert.throws(() => emptyOutputDir("chrome", other.chrome, other.root), /it holds dist.Package\.JSON, like a source folder/);
		assert.ok(existsSync(join(other.chrome, "dist", "Package.JSON")));
	});
	test("a link to a checkout is removed as a link, the checkout keeps its files", () => {
		const { root, outside, chrome } = repo();
		fill(outside, [".git/", "package.json"]);
		fill(chrome, ["manifest.json", "images/"]);
		symlinkSync(outside, join(chrome, "images", "linked"), "junction");
		emptyOutputDir("chrome", chrome, root);
		assert.deepEqual(readdirSync(chrome), []);
		assert.ok(untouched(outside) && existsSync(join(outside, ".git", "file.txt")) && existsSync(join(outside, "package.json")));
	});
	test("a release folder with anything else in it keeps its files", () => {
		const { root } = repo();
		fill(join(root, "release"), ["tab-manager-plus-7.1.0.chrome.zip", "notes.txt"]);
		assert.throws(() => emptyOutputDir("release", join(root, "release"), root), /refusing to empty .*release: it does not look like our output/);
		assert.equal(readdirSync(join(root, "release")).length, 2);
	});
	test("a wrong name deletes nothing", () => {
		const { root, chrome } = repo();
		fill(chrome, ["manifest.json", "popup.html"]);
		for (const name of ["", "..", "edge", chrome, "release"]) assert.throws(() => emptyOutputDir(name, chrome, root), /refusing to empty/, name);
		assert.equal(readdirSync(chrome).length, 2);
	});
	test("the repository itself, a folder of another repository and a folder outside keep their files", () => {
		const { root, outside } = repo();
		const other = repo();
		fill(root, ["manifest.json", "popup.html"]);
		fill(other.chrome, ["manifest.json", "popup.html"]);
		fill(outside, ["manifest.json"]);
		assert.throws(() => emptyOutputDir("chrome", root, root), /is not inside the repository/);
		assert.throws(() => emptyOutputDir("chrome", join(root, "build", "chrome", "..", ".."), root), /is not inside the repository/);
		assert.throws(() => emptyOutputDir("chrome", other.chrome, root), /is not inside the repository/);
		assert.throws(() => emptyOutputDir("chrome", outside, root), /is not inside the repository/);
		assert.throws(() => emptyOutputDir("chrome", join("build", "chrome"), root), /is not inside the repository/);
		assert.equal(readdirSync(root).length, 2);
		assert.equal(readdirSync(other.chrome).length, 2);
		assert.ok(untouched(outside) && existsSync(join(outside, "manifest.json")));
	});
	test("an output folder that is a link keeps the files of its target", () => {
		const { root, outside, chrome } = repo();
		fill(outside, ["manifest.json"]);
		mkdirSync(dirname(chrome));
		symlinkSync(outside, chrome, "junction");
		assert.throws(() => emptyOutputDir("chrome", chrome, root), /refusing to empty .*outside-\d+: .* is not inside the repository/);
		assert.ok(untouched(outside) && existsSync(join(outside, "manifest.json")));
	});
	test("a build folder that is a link keeps the files of its target", () => {
		const { root, outside, chrome } = repo();
		fill(join(outside, "chrome"), ["manifest.json", "popup.html"]);
		symlinkSync(outside, join(root, "build"), "junction");
		assert.throws(() => emptyOutputDir("chrome", chrome, root), /is not inside the repository/);
		assert.equal(readdirSync(join(outside, "chrome")).length, 2);
		assert.ok(untouched(outside));
	});
	test("a link inside the folder is removed, its target keeps its files", () => {
		const { root, outside, chrome } = repo();
		fill(chrome, ["manifest.json", "images/"]);
		symlinkSync(outside, join(chrome, "linked"), "junction");
		symlinkSync(outside, join(chrome, "images", "linked"), "junction");
		emptyOutputDir("chrome", chrome, root);
		assert.deepEqual(readdirSync(chrome), []);
		assert.ok(untouched(outside));
	});
	test("a file in the place of the folder is refused", () => {
		const { root, chrome } = repo();
		fill(dirname(chrome), ["chrome"]);
		assert.throws(() => emptyOutputDir("chrome", chrome, root));
		assert.ok(existsSync(chrome));
	});

	describe("emptyToolDir", () => {
		/** A new folder to hand to a tool, in a pretend repository, holding `names`. */
		function folder(names : string[]) {
			const made = repo();
			const dir = join(made.root, "out");
			fill(dir, names);
			return { ...made, dir };
		}
		const SHAPES : Record<string, string[]> = {
			site: [".nojekyll", "index.html", "css/", "images/"],
			shots: ["popup-blocks-dark-800x600.png", "options-na-light-800x600@z125.PNG"],
			diff: ["popup-blocks-dark-800x600.png"],
			report: ["report.json", "index.html"],
		};

		test("creates a missing folder, also below a missing one", () => {
			const { root } = repo();
			const dir = join(root, "a", "b");
			assert.equal(emptyToolDir("shots", dir, root), dir);
			assert.deepEqual(readdirSync(dir), []);
		});
		test("empties a folder that holds what the tool writes", () => {
			for (const [kind, names] of Object.entries(SHAPES)) {
				const { root, dir } = folder(names);
				emptyToolDir(kind, dir, root);
				assert.deepEqual(readdirSync(dir), [], kind);
			}
		});
		test("empties shots with their diff folder, and a report with its strips", () => {
			const shots = folder(SHAPES.shots);
			fill(join(shots.dir, "diff"), ["a.png"]);
			emptyToolDir("shots", shots.dir, shots.root);
			assert.deepEqual(readdirSync(shots.dir), []);
			const report = folder(SHAPES.report);
			fill(join(report.dir, "strips"), ["a.png", "b.png"]);
			emptyToolDir("report", report.dir, report.root);
			assert.deepEqual(readdirSync(report.dir), []);
		});
		test("a folder with anything else in it keeps its files", () => {
			const cases : [string, string[]][] = [
				["site", ["index.html", "css/"]],
				["site", [".nojekyll/", "index.html"]],
				["shots", [...SHAPES.shots, "verify-system.mjs"]],
				["shots", [...SHAPES.shots, "dpr1/"]],
				["shots", ["holiday.png/"]],
				["diff", ["a.png", "notes.txt"]],
				["report", [...SHAPES.report, "w500/"]],
				["report", ["report.json/"]],
				["shots", SHAPES.site],
				["report", SHAPES.shots],
				["site", [".nojekyll", "package.json"]],
				["shots", ["a.png", ".git/"]],
			];
			for (const [kind, names] of cases) {
				const { root, dir } = folder(names);
				assert.throws(() => emptyToolDir(kind, dir, root), /refusing to empty .*out: it (does not look like our output|holds .*, like a source folder)/, `${kind}: ${names}`);
				assert.equal(readdirSync(dir).length, names.length, `${kind}: ${names}`);
			}
		});
		test("a diff or strips folder with anything but images in it keeps its files", () => {
			const shots = folder(SHAPES.shots);
			fill(join(shots.dir, "diff"), ["a.png", "thesis.docx"]);
			assert.throws(() => emptyToolDir("shots", shots.dir, shots.root), /does not look like our output/);
			assert.ok(existsSync(join(shots.dir, "diff", "thesis.docx")));
			const report = folder(SHAPES.report);
			fill(join(report.dir, "strips"), ["photos/"]);
			assert.throws(() => emptyToolDir("report", report.dir, report.root), /does not look like our output/);
			assert.ok(existsSync(join(report.dir, "strips", "photos", "file.txt")));
		});
		test("a site with a checkout further down keeps its files", () => {
			const { root, dir } = folder(SHAPES.site);
			fill(join(dir, "images", "nested"), ["node_modules/", "work.txt"]);
			assert.throws(() => emptyToolDir("site", dir, root), /refusing to empty .*out: it holds images.nested.node_modules, like a source folder/);
			assert.ok(existsSync(join(dir, "images", "nested", "work.txt")) && existsSync(join(dir, ".nojekyll")));
		});
		test("a wrong kind deletes nothing", () => {
			const { root, dir } = folder(SHAPES.shots);
			for (const kind of ["", "chrome", "..", dir]) assert.throws(() => emptyToolDir(kind, dir, root), /is not a tool output/, kind);
			assert.equal(readdirSync(dir).length, 2);
		});
		test("the repository and a folder that holds it keep their files", () => {
			const { root } = repo();
			fill(root, [".nojekyll", "index.html"]);
			assert.throws(() => emptyToolDir("site", root, root), /holds the repository/);
			assert.throws(() => emptyToolDir("site", join(root, "x", ".."), root), /holds the repository/);
			assert.throws(() => emptyToolDir("site", dirname(root), root), /holds the repository/);
			assert.equal(readdirSync(root).length, 2);
		});
		test("a folder that is a link keeps the files of its target", () => {
			const { root, outside } = repo();
			fill(outside, ["a.png"]);
			rmSync(join(outside, "deep"), { recursive: true });
			rmSync(join(outside, "keep.txt"));
			symlinkSync(outside, join(root, "out"), "junction");
			assert.throws(() => emptyToolDir("shots", join(root, "out"), root), /is a link or a file, not a folder/);
			assert.deepEqual(readdirSync(outside), ["a.png"]);
		});
		test("a link inside the folder is refused where images are expected, and removed in a site", () => {
			const shots = folder(SHAPES.shots);
			symlinkSync(shots.outside, join(shots.dir, "diff"), "junction");
			assert.throws(() => emptyToolDir("shots", shots.dir, shots.root), /does not look like our output/);
			const site = folder(SHAPES.site);
			symlinkSync(site.outside, join(site.dir, "linked"), "junction");
			symlinkSync(site.outside, join(site.dir, "images", "linked"), "junction");
			emptyToolDir("site", site.dir, site.root);
			assert.deepEqual(readdirSync(site.dir), []);
			assert.ok(untouched(shots.outside) && untouched(site.outside));
		});
	});

	describe("removeFromOutputDir", () => {
		test("removes a file and a folder inside", () => {
			const { root, chrome } = repo();
			fill(chrome, ["manifest.json", "popup.html", "images/"]);
			removeFromOutputDir("chrome", chrome, "popup.html", root);
			removeFromOutputDir("chrome", chrome, "images/file.txt", root);
			removeFromOutputDir("chrome", chrome, "not-there.html", root);
			removeFromOutputDir("chrome", chrome, "not-there/either.html", root);
			assert.deepEqual(readdirSync(chrome).sort(), ["images", "manifest.json"]);
			removeFromOutputDir("chrome", chrome, "images", root);
			assert.deepEqual(readdirSync(chrome), ["manifest.json"]);
		});
		test("refuses the folder itself and anything outside of it", () => {
			const { root, outside, chrome } = repo();
			fill(chrome, ["manifest.json"]);
			fill(root, ["popup.html"]);
			for (const path of ["", ".", "..", "../..", "../popup.html", "images/../../../popup.html", join(outside, "keep.txt"), outside]) {
				assert.throws(() => removeFromOutputDir("chrome", chrome, path, root), /refusing to remove .*: it is not inside/, path);
			}
			assert.ok(untouched(outside) && existsSync(join(root, "popup.html")) && existsSync(join(chrome, "manifest.json")));
		});
		test("refuses a folder that is not the output folder", () => {
			const { root, outside, chrome } = repo();
			fill(chrome, ["manifest.json"]);
			fill(root, ["popup.html"]);
			assert.throws(() => removeFromOutputDir("chrome", root, "popup.html", root), /is not an output folder/);
			assert.throws(() => removeFromOutputDir("chrome", outside, "keep.txt", root), /is not an output folder/);
			assert.throws(() => removeFromOutputDir("edge", chrome, "manifest.json", root), /is not an output folder/);
			assert.throws(() => removeFromOutputDir("firefox", chrome, "manifest.json", root), /is not an output folder/);
			assert.ok(untouched(outside) && existsSync(join(root, "popup.html")) && existsSync(join(chrome, "manifest.json")));
		});
		test("removes a link inside as a link, and nothing through a link", () => {
			const { root, outside, chrome } = repo();
			fill(chrome, ["manifest.json", "images/"]);
			symlinkSync(outside, join(chrome, "linked"), "junction");
			symlinkSync(outside, join(chrome, "images", "linked"), "junction");
			assert.throws(() => removeFromOutputDir("chrome", chrome, "linked/keep.txt", root), /refusing to remove .*outside-\d+.keep\.txt: it is not inside/);
			assert.throws(() => removeFromOutputDir("chrome", chrome, "images/linked/deep", root), /it is not inside/);
			assert.throws(() => removeFromOutputDir("chrome", chrome, "images/linked/deep/keep.txt", root), /it is not inside/);
			assert.ok(untouched(outside));
			removeFromOutputDir("chrome", chrome, "images/linked", root);
			removeFromOutputDir("chrome", chrome, "linked", root);
			assert.deepEqual(readdirSync(chrome).sort(), ["images", "manifest.json"]);
			assert.deepEqual(readdirSync(join(chrome, "images")), ["file.txt"]);
			assert.ok(untouched(outside));
		});
	});
});
