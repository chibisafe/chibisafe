import staticPlugin from '@fastify/static';
import type { FastifyPluginAsync } from 'fastify';

export const mediaRoutes: FastifyPluginAsync<{ root: URL; isAvailable: (name: string) => boolean }> = async (
	app,
	{ root, isAvailable },
) => {
	// Quarantine and restore reuse media URLs, so cached responses must be revalidated.
	app.addHook('onSend', async (request, reply, payload) => {
		if (request.url.startsWith('/api/media/')) {
			reply.header('cache-control', 'public, no-cache, must-revalidate');
			reply.header('content-security-policy', 'sandbox');
		}
		return payload;
	});

	await app.register(staticPlugin, {
		root,
		serve: false,
		index: false,
	});

	// Validate here: wildcard routing and allowedPath trigger directory scans for path spelling.
	app.get<{ Params: { '*': string } }>('/api/media/*', { schema: { hide: true } }, async (request, reply) => {
		const pathName = request.params['*'];
		if (
			!/^[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/.test(pathName) &&
			!/^thumbnails\/[A-Za-z0-9_-]+\.(?:webp|webm)$/.test(pathName)
		) {
			reply.callNotFound();
			return reply;
		}
		if (!isAvailable(pathName)) return reply.status(404).send({ message: 'Not found' });
		return reply.sendFile(pathName);
	});
};
