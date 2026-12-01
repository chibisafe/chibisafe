import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import staticPlugin from '@fastify/static';
import type { FastifyPluginAsync } from 'fastify';

const mediaFilename = /^([A-Za-z0-9_-]+)\.[A-Za-z0-9]+$/;

export const mediaRoutes: FastifyPluginAsync<{
	root: URL;
	isAvailable: (name: string) => boolean;
	canPreviewVideo: (filename: string, identifier: string) => boolean;
}> = async (app, { root, isAvailable, canPreviewVideo }) => {
	const rootPath = fileURLToPath(root);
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
		setHeaders: (reply) => {
			const { preview } = reply.request.query as { preview?: string };
			const { '*': pathName } = reply.request.params as { '*'?: string };
			// Apply after the file server's extension-based type, only for existing files.
			// A fixed PDF MIME type selects the PDF parser even for an original .bin extension.
			if (preview === 'pdf' && pathName && !pathName.startsWith('thumbnails/')) reply.type('application/pdf');
		},
	});

	app.get<{ Params: { filename: string } }>(
		'/api/media/video-previews/:filename',
		{ schema: { hide: true } },
		async (request, reply) => {
			const { filename } = request.params;
			const identifier = mediaFilename.exec(filename)?.[1];
			if (!identifier) return reply.status(404).send({ message: 'Not found' });
			const original = await stat(join(rootPath, filename)).catch(() => undefined);
			if (!original?.isFile() || !canPreviewVideo(filename, identifier)) {
				return reply.status(404).send({ message: 'Not found' });
			}
			return reply.sendFile(`thumbnails/${identifier}.webp`);
		},
	);

	// Validate here: wildcard routing and allowedPath trigger directory scans for path spelling.
	app.get<{ Params: { '*': string } }>('/api/media/*', { schema: { hide: true } }, async (request, reply) => {
		const pathName = request.params['*'];
		if (!mediaFilename.test(pathName) && !/^thumbnails\/[A-Za-z0-9_-]+\.(?:webp|webm)$/.test(pathName)) {
			reply.callNotFound();
			return reply;
		}
		if (!isAvailable(pathName)) return reply.status(404).send({ message: 'Not found' });
		return reply.sendFile(pathName);
	});
};
