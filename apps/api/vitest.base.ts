export const apiVitestBase = {
	resolve: {
		tsconfigPaths: true,
		alias: {
			'@': new URL('./src', import.meta.url).pathname,
		},
	},
};
