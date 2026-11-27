import { defineProject } from 'vite-plus/test/config';
import { apiVitestBase } from './vitest.base.ts';

export default defineProject({
	...apiVitestBase,
	test: {
		name: 'api-unit',
		environment: 'node',
		include: ['__tests__/**/*.test.ts', '__tests__/**/*.test.tsx'],
	},
});
