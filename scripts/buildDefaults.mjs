// Optional personal defaults for a self-built extension, see CONTRIBUTING.md.
//
// defaults.local.json (git-ignored, repo root) holds {"setting": value, ...}.
// When it exists, build.mjs checks it here and scripts/bundle.mjs lays it over SETTING_DEFAULTS
// in the bundles.
// Without the file nothing changes: the bundles are the ones of a plain build.
// Only the defaults move: a value the user stored always wins.

import * as esbuild from 'esbuild'
import { readFileSync } from 'node:fs'
import { settingProblem } from '../src/popup/settingsFile.ts'

export const DEFAULTS_FILE = 'defaults.local.json'

/** The problems of `overrides` against the built-in `defaults`, one line each; empty when it is usable. */
export function buildDefaultsProblems(overrides, defaults) {
	if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) return ['the file must hold one JSON object, like {"tabLimit": 20}']
	const problems = []
	for (const [key, value] of Object.entries(overrides)) {
		const problem = settingProblem(key, value, defaults)
		if (problem) problems.push(`${key}: ${problem}`)
	}
	return problems
}

/** SETTING_DEFAULTS as src/helpers/settings.ts builds it, without any override. */
export async function builtInDefaults() {
	const result = await esbuild.build({
		entryPoints: ['src/helpers/settings.ts'],
		bundle: true,
		write: false,
		format: 'esm',
		platform: 'node',
		logLevel: 'silent',
		define: { IS_FIREFOX: 'false', IS_CHROME: 'true' },
		// settings.ts imports the browser polyfill, which only loads inside an extension
		plugins: [{
			name: 'no-polyfill',
			setup(build) {
				build.onResolve({ filter: /^webextension-polyfill$/ }, () => ({ path: 'polyfill', namespace: 'stub' }))
				build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: '' }))
			},
		}],
	})
	const code = Buffer.from(result.outputFiles[0].contents).toString('base64')
	return (await import('data:text/javascript;base64,' + code)).SETTING_DEFAULTS
}

/** Reads and checks defaults.local.json; throws an Error with a readable message when it cannot be used. */
export async function loadBuildDefaults(file = DEFAULTS_FILE) {
	let overrides
	try {
		overrides = JSON.parse(readFileSync(file, 'utf8'))
	} catch (error) {
		throw new Error(`${file} is not valid JSON: ${error.message}`)
	}
	const problems = buildDefaultsProblems(overrides, await builtInDefaults())
	if (problems.length > 0) throw new Error(`${file} cannot be used:\n  ${problems.join('\n  ')}`)
	return overrides
}
