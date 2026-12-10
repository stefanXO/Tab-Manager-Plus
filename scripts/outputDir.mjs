// The only place a build script deletes a folder's contents from.
//
// build.mjs and scripts/package.mjs start from an empty output folder. Emptying a
// folder is the one step that can cost somebody their files, so it runs only when
// the folder is provably ours: any doubt is an error that names the path, never a delete.
//
//   - the folder is one of OUTPUT_DIRS, picked by name, never by a free path
//   - it is exactly <repo root>/<that path>, with the repo root taken from where this
//     file is, not from the working directory, and with links resolved on both sides
//     (a build/chrome that is a junction to somewhere else is refused)
//   - a folder that holds something must look like our output, see OUTPUT_DIRS
//   - a link inside the folder is removed as a link; its target is never entered,
//     and nothing is removed through a link either

import { lstatSync, mkdirSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, parse, relative, resolve } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const MANIFEST = 'manifest.json'

// a folder that merely carries the right name proves nothing: the entries must be plain files
const hasManifest = (entries) => entries.some((entry) => entry.name === MANIFEST && entry.isFile())
const onlyPackages = (entries) => entries.every((entry) => entry.isFile() && /^tab-manager-plus-.+\.(zip|xpi|crx)$/.test(entry.name))

/** The folders that may be emptied: `path` below the repo root, and `ours`, which says whether these entries (fs.Dirent) are our output. */
export const OUTPUT_DIRS = {
	chrome: { path: join('build', 'chrome'), ours: hasManifest, holds: `a ${MANIFEST} file` },
	firefox: { path: join('build', 'firefox'), ours: hasManifest, holds: `a ${MANIFEST} file` },
	release: { path: 'release', ours: onlyPackages, holds: 'only tab-manager-plus-* package files' },
}

// what a checkout holds and no output folder ever does
const SOURCE_TREE = ['.git', 'package.json', 'node_modules']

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

/** Why a folder with these entries (fs.Dirent: `name`, `isFile()`) must not be emptied as output folder `name`, or null. */
export function contentProblem(name, entries) {
	if (entries.length === 0) return null
	const source = entries.find((entry) => SOURCE_TREE.includes(entry.name))
	if (source) return `it holds ${source.name}, like a source folder`
	if (!OUTPUT_DIRS[name].ours(entries)) return `it does not look like our output (that holds ${OUTPUT_DIRS[name].holds}). If it is, delete it by hand and run again`
	return null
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

	mkdirSync(target, { recursive: true })
	if (!lstatSync(target).isDirectory()) refuse('it is a link or a file, not a folder')
	const entries = readdirSync(target, { withFileTypes: true })
	const doubt = contentProblem(name, entries)
	if (doubt) refuse(doubt)
	const names = entries.map((entry) => entry.name)

	// the manifest is what marks the folder as ours, so it goes last: a clean that
	// stops halfway leaves a folder the next run still accepts
	for (const entry of names.filter((entry) => entry !== MANIFEST)) rmSync(join(target, entry), REMOVE)
	rmSync(join(target, MANIFEST), REMOVE)
	return target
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
