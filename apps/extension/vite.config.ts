import common from 'eslint-config-neon/oxlint/common';
import node from 'eslint-config-neon/oxlint/node';
import prettier from 'eslint-config-neon/oxlint/prettier';
import typescript from 'eslint-config-neon/oxlint/typescript';
import { defineConfig } from 'vite-plus';

export default defineConfig({
	run: {
		tasks: {
			'format:staged': { command: 'vp fmt --no-error-on-unmatched-pattern', cache: false },
			'lint:staged': {
				command: 'vp lint --tsconfig=tsconfig.eslint.json --type-aware --fix --fix-suggestions',
				cache: false,
			},
			typecheck: {
				command: 'vp check --no-fmt --no-lint src',
				cache: {
					output: [],
				},
			},
			bundle: {
				command: 'wxt build',
				dependsOn: ['typecheck'],
				cache: {
					env: ['NODE_ENV', 'WXT_*'],
					input: [
						{
							auto: true,
						},
						'!dist/**',
						'!.wxt/**',
					],
					output: ['dist/**', '.wxt/**'],
				},
			},
		},
	},
	fmt: {
		printWidth: 120,
		useTabs: true,
		singleQuote: true,
		quoteProps: 'as-needed',
		trailingComma: 'all',
		endOfLine: 'lf',
		ignorePatterns: [
			'tsup.config.bundled*',
			'vitest.config.ts.timestamp*',
			'pnpm-lock.yaml',
			'dist',
			'coverage',
			'.output',
			'.vercel',
			'.cache',
			'openapiSchema.ts',
		],
		sortImports: {
			groups: [['builtin'], ['external'], ['internal'], ['parent'], ['sibling'], ['index']],
			ignoreCase: false,
			newlinesBetween: false,
		},
		sortTailwindcss: {
			functions: ['cva', 'cx', 'compose'],
			stylesheet: './src/styles/base.css',
		},
	},
	lint: {
		extends: [common, node, typescript, prettier],

		ignorePatterns: [
			'**/node_modules/',
			'.git/',
			'**/dist/',
			'**/template/',
			'**/coverage/',
			'**/.output/',
			'**/openapiSchema.ts',
		],
		rules: {
			'id-length': [
				2,
				{
					exceptions: ['_', '$', 'a', 'b', 'e', 'p', 'q', 'v', 'x', 'y'],
					min: 2,
				},
			],
			'no-restricted-globals': 0,
			'typescript/unbound-method': 0,
		},
	},
});
