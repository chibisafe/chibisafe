import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { nitro } from 'nitro/vite';
import { type Connect, defineConfig, loadEnv } from 'vite';
import { AI_CONTENT_SIGNAL, NO_INDEX, denyCrawler, isPublicPage } from './src/utils/crawling.ts';

export default defineConfig(({ command, mode }) => {
	const env = loadEnv(mode, process.cwd(), '');
	if (command === 'serve') process.env.BASE_API_URL ??= env.BASE_API_URL ?? 'http://localhost:3001';

	return {
		plugins: [
			tailwindcss(),
			tanstackStart({ server: { entry: 'server' } }),
			nitro({
				preset: 'node-server',
				plugins: ['./src/utils/crawlerPlugin.server.ts'],
				serverAssets: [{ baseName: 'sharing', dir: './src/assets/sharing' }],
				traceDeps: ['sharp*', '@img/sharp-*', 'harfbuzzjs*']
			}),
			viteReact(),
			{
				name: 'crawler-policy',
				configureServer(server) {
					server.middlewares.use((request, response, next) => {
						const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
						response.setHeader('Content-Signal', AI_CONTENT_SIGNAL);
						if (!isPublicPage(pathname)) response.setHeader('X-Robots-Tag', NO_INDEX);
						if (!denyCrawler(pathname, request.headers['user-agent'] ?? '')) return next();
						response.statusCode = 403;
						response.setHeader('Cache-Control', 'private, no-store');
						response.setHeader('X-Robots-Tag', NO_INDEX);
						response.end('Crawler access denied.');
					});
				}
			},
			{
				name: 'client-disconnects',
				configureServer(server) {
					return () => {
						const handleDisconnect: Connect.ErrorHandleFunction = (error, request, _response, next) => {
							// Aborted uploads are expected. Keep other request/build errors visible.
							if (request.aborted && error?.code === 'ECONNRESET') return;
							next(error);
						};
						server.middlewares.use(handleDisconnect);
					};
				}
			}
		],
		server: { port: 24424 },
		worker: { format: 'es' },
		resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
		define: {
			'import.meta.env.VITE_BASE_API_URL': JSON.stringify(env.VITE_BASE_API_URL ?? '')
		}
	};
});
