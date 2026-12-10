// The only place a build script deletes a folder's contents from.
//
// build.mjs and scripts/package.mjs start from an empty output folder. Emptying a
// folder is the one step that can cost somebody their files, so it runs only when
// the folder is provably ours: any doubt is an error that names the path, never a delete.
//
// Output folders of the build (emptyOutputDir):
//   - the folder is one of OUTPUT_DIRS, picked by name, never by a free path
//   - it is exactly <repo root>/<that path>, with the repo root taken from where this
//     file is, not from the working directory, and with links resolved on both sides
//     (a build/chrome that is a junction to somewhere else is refused)
//   - a folder that holds something must look like our output, see OUTPUT_DIRS, and
//     must not hold what only a checkout holds (.git, package.json, node_modules) at any depth
//   - a link inside the folder is removed as a link; its target is never entered,
//     and nothing is removed through a link either
//
// Folders a tools/ script writes where its caller says (emptyToolDir): there is no
// fixed place to hold them to, so what they hold decides. A folder that holds
// something is emptied only when all of it is what that tool writes, see TOOL_DIRS;
// a link, a drive, and a folder with the repository or the home folder in it are refused.

import { lstatSync, mkdirSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, parse, relative, resolve } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const MANIFEST = 'manifest.json'

// a folder that merely carries the right name proves nothing: the entries must be plain files
const hasManifest = (entries) => entries.some((entry) => entry.name === MANIFEST && entry.isFile())
const onlyPackages = (entries) => entries.every((entry) => entry.isFile() && /^tab-manager-plus-.+\.(zip|xpi|crx)$/.test(entry.name))

const isPng = (entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.png')
/** Whether the folder `name` in `dir` is a real folder of .png files and nothing else. */
const pngFolder = (dir, name) => readdirSync(join(dir, name), { withFileTypes: true }).every(isPng)

/**
 * The folders that may be emptied: `path` below the repo root, and `ours`, which says whether these
 * entries (fs.Dirent) are our output. The entry named `last` is what the folder is known by: it is removed last.
 */
export const OUTPUT_DIRS = {
	chrome: { path: join('build', 'chrome'), ours: hasManifest, holds: `a ${MANIFEST} file`, last: MANIFEST },
	firefox: { path: join('build', 'firefox'), ours: hasManifest, holds: `a ${MANIFEST} file`, last: MANIFEST },
	release: { path: 'release', ours: onlyPackages, holds: 'only tab-manager-plus-* package files' },
}

const NOJEKYLL = '.nojekyll'
const REPORT = { 'report.json': 'file', 'index.html': 'file', strips: 'folder' }

/** What a tools/ script may empty, wherever its caller puts it: `ours(entries, dir)` says whether the folder holds its output only. */
export const TOOL_DIRS = {
	// tools/site/build.mjs
	site: { ours: (entries) => entries.some((entry) => entry.name === NOJEKYLL && entry.isFile()), holds: `a ${NOJEKYLL} file`, last: NOJEKYLL },
	// tools/css-baseline/shoot.mjs; compare.mjs adds diff/ to such a folder
	shots: { ours: (entries, dir) => entries.every((entry) => isPng(entry) || (entry.name === 'diff' && entry.isDirectory() && pngFolder(dir, 'diff'))), holds: 'only .png files, and a diff folder of them' },
	// the diff/ of tools/css-baseline/compare.mjs
	diff: { ours: (entries) => entries.every(isPng), holds: 'only .png files' },
	// tools/css-baseline/report.mjs
	report: {
		ours: (entries, dir) => entries.every((entry) => (REPORT[entry.name] === 'file' && entry.isFile()) || (REPORT[entry.name] === 'folder' && entry.isDirectory() && pngFolder(dir, entry.name))),
		holds: 'only report.json, index.html and a strips folder of .png files',
	},
}

// what a checkout holds and no output folder ever does, at any depth; compared without
// case, as Windows and macOS would open Package.json for package.json
const SOURCE_TREE = ['.git', 'package.json', 'node_modules']
const isSource = (entry) => SOURCE_TREE.includes(entry.name.toLowerCase())

/** The first entry below `dir` that only a checkout holds, as a path from `dir`, or null. Links are not entered. */
function sourceBelow(dir) {
	const entries = readdirSync(dir, { withFileTypes: true })
	const source = entries.find(isSource)
	if (source) return source.name
	for (const entry of entries) {
		const below = entry.isDirectory() ? sourceBelow(join(dir, entry.name)) : null
		if (below) return join(entry.name, below)
	}
	return null
}

// a file another program holds for a moment (a sync client, the browser) is tried again
const REMOVE = { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }

/**
 * Why the folder `dir` must not be emptied as output folder `name` of the repository at `root`, or null.
 * Compares strings only: both paths are expected absolute and with links resolved, see `real`.
 */
export function outputDirProblem(name, dir, root) {
	if (typeof name !== 'string' || !Object.hasOwn(OUTPUT_DIRS, name)) return `"${name}" is not an output folder (${Object.keys(OUTPUT_DIRS).join(', ')})`
	if (!isAbsolute(dir) || !isAbsolute(root)) return 'the folder and the repository must be absolute paths'
	if (dir === parse(dir).root || dir === homedir()) return 'it is a drive or the home folder'
	const below = relative(root, dir)
	if (below === '' || below.startsWith('..') || isAbsolute(below)) return `it is not inside the repository ${root}`
	const expected = join(root, OUTPUT_DIRS[name].path)
	if (dir !== expected) return `it is not ${expected}`
	return null
}

/** Why a folder `dir` with these entries (fs.Dirent) must not be emptied as the output `kind` describes, or null. */
function shapeProblem(kind, entries, dir) {
	if (entries.length === 0) return null
	const source = entries.find(isSource)
	if (source) return `it holds ${source.name}, like a source folder`
	if (!kind.ours(entries, dir)) return `it does not look like our output (that holds ${kind.holds}). If it is, delete it by hand and run again`
	return null
}

/** Why a folder with these entries (fs.Dirent: `name`, `isFile()`) must not be emptied as output folder `name`, or null. */
export function contentProblem(name, entries) {
	return shapeProblem(OUTPUT_DIRS[name], entries)
}

/** Whether `path` is `folder` or lies inside of it. */
function within(folder, path) {
	const below = relative(folder, path)
	return below === '' || (!below.startsWith('..') && !isAbsolute(below))
}

/**
 * Why the folder `dir` must not be emptied as tool output `kind`, as far as its place tells, or null.
 * Compares strings only: the paths are expected absolute and with links resolved.
 */
export function toolDirProblem(kind, dir, root, home = homedir()) {
	if (typeof kind !== 'string' || !Object.hasOwn(TOOL_DIRS, kind)) return `"${kind}" is not a tool output (${Object.keys(TOOL_DIRS).join(', ')})`
	if (!isAbsolute(dir) || !isAbsolute(root)) return 'the folder and the repository must be absolute paths'
	if (dir === parse(dir).root) return 'it is a drive'
	if (within(dir, root)) return `it holds the repository ${root}`
	if (within(dir, home)) return `it holds the home folder ${home}`
	return null
}

/** Empties the checked folder `target` of output `kind`, creating it when missing; `refuse` throws. */
function emptyChecked(kind, target, refuse) {
	mkdirSync(target, { recursive: true })
	if (!lstatSync(target).isDirectory()) refuse('it is a link or a file, not a folder')
	const entries = readdirSync(target, { withFileTypes: true })
	const doubt = shapeProblem(kind, entries, target)
	if (doubt) refuse(doubt)
	// everything below goes too, so a checkout further down counts as much as one at the top
	const source = sourceBelow(target)
	if (source) refuse(`it holds ${source}, like a source folder`)

	// what marks the folder as ours goes last: a clean that stops halfway leaves
	// a folder the next run still accepts
	const names = entries.map((entry) => entry.name)
	for (const entry of names.filter((entry) => entry !== kind.last)) rmSync(join(target, entry), REMOVE)
	if (kind.last) rmSync(join(target, kind.last), REMOVE)
	return target
}

/** `path` with links resolved and in the case the disk has; the part that does not exist yet stays as given. */
function real(path) {
	try {
		return realpathSync.native(path)
	} catch {
		const parent = dirname(path)
		return parent === path ? path : join(real(parent), basename(path))
	}
}

/**
 * Empties the output folder `name`, creating it when missing, and returns its path.
 * `dir` is the folder the caller is about to write into; an Error is thrown, and nothing
 * deleted, unless that is the output folder `name` of the repository at `root`.
 */
export function emptyOutputDir(name, dir, root = REPO_ROOT) {
	const target = real(resolve(dir))
	const refuse = (why) => { throw new Error(`refusing to empty ${target}: ${why}`) }

	const problem = outputDirProblem(name, target, real(resolve(root)))
	if (problem) refuse(problem)

	return emptyChecked(OUTPUT_DIRS[name], target, refuse)
}

/**
 * Empties the folder `dir` a tools/ script was told to write into, creating it when missing, and returns its path.
 * An Error is thrown, and nothing deleted, unless the folder is empty or holds only what tool output `kind` is made of.
 */
export function emptyToolDir(kind, dir, root = REPO_ROOT) {
	const asked = resolve(dir)
	const target = real(asked)
	const refuse = (why) => { throw new Error(`refusing to empty ${target}: ${why}`) }

	// the folder itself must not be a link (the folders above it may be: a temp folder often is)
	const found = lstatSync(asked, { throwIfNoEntry: false })
	if (found && !found.isDirectory()) refuse(`${asked} is a link or a file, not a folder`)
	const problem = toolDirProblem(kind, target, real(resolve(root)), real(homedir()))
	if (problem) refuse(problem)
	return emptyChecked(TOOL_DIRS[kind], target, refuse)
}

/**
 * Removes `path` (relative to `dir`) from the output folder `name`; throws, and removes nothing,
 * when `dir` is not that folder or the path does not stay inside of it.
 */
export function removeFromOutputDir(name, dir, path, root = REPO_ROOT) {
	const folder = real(resolve(dir))
	const asked = resolve(dir, path)
	// the folders above the entry are resolved, the entry is not: a link is removed
	// as a link, but nothing is removed through a link that leads out of the folder
	const target = join(real(dirname(asked)), basename(asked))
	const refuse = (why) => { throw new Error(`refusing to remove ${target}: ${why}`) }

	const problem = outputDirProblem(name, folder, real(resolve(root)))
	if (problem) refuse(`${folder} is not an output folder, ${problem}`)
	const below = relative(folder, target)
	if (below === '' || below.startsWith('..') || isAbsolute(below)) refuse(`it is not inside ${folder}`)
	rmSync(target, REMOVE)
}
