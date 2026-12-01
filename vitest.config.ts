import { defineConfig } from 'vite-plus/test/config';

export default defineConfig({
	test: {
		projects: ['apps/*/vitest.unit.config.ts'],
		passWithNoTests: true,
		coverage: {
			enabled: true,
			provider: 'v8',
			reporter: ['text', 'html', 'cobertura'],
			exclude: ['**/components/ui', '**/schemas', '**/styles', '**/util'],
		},
	},
});
