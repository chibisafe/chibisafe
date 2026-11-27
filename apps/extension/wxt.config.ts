import { defineConfig } from 'wxt';

export default defineConfig({
	srcDir: 'src',
	publicDir: 'src/public',
	outDir: 'dist',
	manifest: ({ browser }) => {
		if (browser === 'firefox') {
			return {
				permissions: [
					'contextMenus',
					'storage',
					'notifications',
					'scripting',
					'webRequest',
					'webRequestBlocking',
					'<all_urls>',
				],
			};
		}

		return {
			host_permissions: ['<all_urls>'],
			permissions: ['contextMenus', 'storage', 'notifications', 'scripting', 'declarativeNetRequest'],
		};
	},
	webExt: {
		openConsole: true,
		openDevtools: true,
		startUrls: ['http://localhost:3001/api/docs', 'edge://extensions'],
	},
});
