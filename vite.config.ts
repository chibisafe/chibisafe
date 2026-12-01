import { relative, sep } from 'node:path';

import common from 'eslint-config-neon/oxlint/common';
import node from 'eslint-config-neon/oxlint/node';
import prettier from 'eslint-config-neon/oxlint/prettier';
import typescript from 'eslint-config-neon/oxlint/typescript';
import type { defineConfig } from 'vite-plus';

export default {
	staged: {
		'*': (files: readonly string[]) => {
			const commands: string[] = [];
			for (const directory of ['apps/api', '.']) {
				const selected = files.filter((file) => {
					const path = relative(import.meta.dirname, file)
						.split(sep)
						.join('/');
					return directory === '.' ? !path.startsWith('apps/') : path.startsWith(`${directory}/`);
				});
				if (!selected.length) continue;
				// lint-staged parses these as argv without invoking a shell.
				const paths = selected.map((file) => JSON.stringify(file)).join(' ');
				commands.push(
					directory === '.'
						? `vp fmt --no-error-on-unmatched-pattern ${paths}`
						: `vp run ${directory.replace('apps/', '@files/')}#format:staged ${paths}`,
				);
				const sources = selected.filter((file) => {
					const path = relative(import.meta.dirname, file)
						.split(sep)
						.join('/');
					return path.startsWith(`${directory}/src/`) && /\.[cm]?[jt]sx?$/.test(path);
				});
				if (sources.length) {
					commands.push(
						`vp run ${directory.replace('apps/', '@files/')}#lint:staged ${sources.map((file) => JSON.stringify(file)).join(' ')}`,
					);
				}
			}
			return commands;
		},
	},

	fmt: {
		printWidth: 120,
		useTabs: true,
		singleQuote: true,
		sortImports: true,
		ignorePatterns: [
			'pnpm-lock.yaml',
			'**/dist/**',
			'**/coverage/**',
			'**/node_modules/**',
			'**/.output/**',
			'apps/api/drizzle/**',
			'apps/frontend/**',
		],
	},
	lint: {
		extends: [common, node, typescript, prettier],
		ignorePatterns: [
			'**/node_modules/**',
			'**/dist/**',
			'**/coverage/**',
			'**/.output/**',
			'apps/api/drizzle/**',
			'apps/frontend/**',
		],
		rules: {
			'no-restricted-globals': 0,
			'typescript/method-signature-style': 0,
			'typescript/only-throw-error': 0,
		},
		options: {
			typeAware: true,
			typeCheck: true,
			reportUnusedDisableDirectives: 'warn',
		},
	},
} satisfies ReturnType<typeof defineConfig>;
