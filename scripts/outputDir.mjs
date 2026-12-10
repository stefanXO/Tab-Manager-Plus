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
//   - a link inside the folder is removed as a link; its target is never entered

import { lstatSync, mkdirSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, parse, relative, resolve } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const MANIFEST = 'manifest.json'

/** The folders that may be emptied: `path` below the repo root, and `ours`, which says whether these entries are our output. */
export const OUTPUT_DIRS = {
	chrome: { path: join('build', 'chrome'), ours: (names) => names.includes(MANIFEST), holds: `a ${MANIFEST}` },
	firefox: { path: join('build', 'firefox'), ours: (names) => names.includes(MANIFEST), holds: `a ${MANIFEST}` },
	release: { path: 'release', ours: (names) => names.every((name) => /^tab-manager-plus-.+\.(zip|xpi|crx)$/.test(name)), holds: 'only tab-manager-plus-* packages' },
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

/** Why a folder with these entries must not be emptied as output folder `name`, or null. */
export function contentProblem(name, names) {
	if (names.length === 0) return null
	const source = names.find((entry) => SOURCE_TREE.includes(entry))
	if (source) return `it holds ${source}, like a source folder`
	if (!OUTPUT_DIRS[name].ours(names)) return `it does not look like our output (that holds ${OUTPUT_DIRS[name].holds}). If it is, delete it by hand and run again`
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
	const names = readdirSync(target)
	const doubt = contentProblem(name, names)
	if (doubt) refuse(doubt)

	// the manifest is what marks the folder as ours, so it goes last: a clean that
	// stops halfway leaves a folder the next run still accepts
	for (const entry of names.filter((entry) => entry !== MANIFEST)) rmSync(join(target, entry), REMOVE)
	rmSync(join(target, MANIFEST), REMOVE)
	return target
}

/** Removes `path` (relative to the output folder `dir`) from that folder; throws when it would land outside of it. */
export function removeFromOutputDir(dir, path) {
	const target = resolve(dir, path)
	const below = relative(resolve(dir), target)
	if (below === '' || below.startsWith('..') || isAbsolute(below)) throw new Error(`refusing to remove ${target}: it is not inside ${resolve(dir)}`)
	rmSync(target, REMOVE)
}
