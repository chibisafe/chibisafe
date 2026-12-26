import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import staticPlugin from '@fastify/static';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import mime from 'mime';
import { isS3Error, isS3Path, readS3File, statS3File } from '@/util/s3Storage.ts';

const mediaFilename = /^(?<identifier>[A-Za-z0-9_-]+)\.[A-Za-z0-9]+$/;

export const mediaRoutes: FastifyPluginAsync<{
	root: URL;
	getPath: (name: string) => string | undefined;
	canPreviewVideo: (filename: string, identifier: string) => boolean;
}> = async (app, { root, getPath, canPreviewVideo }) => {
	const rootPath = fileURLToPath(root);
	// Quarantine and restore reuse media URLs, so cached responses must be revalidated.
	// This hook is scoped to this plugin's routes. Never gate it on request.url: the router
	// decodes percent-escapes, so /api/%6Dedia/ reaches these handlers under another spelling.
	app.addHook('onSend', async (_request, reply, payload) => {
		reply.header('cache-control', 'public, no-cache, must-revalidate');
		reply.header('content-security-policy', 'sandbox');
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
			const identifier = mediaFilename.exec(filename)?.groups?.identifier;
			if (!identifier) return reply.status(404).send({ message: 'Not found' });
			const path = getPath(filename);
			if (!path) return reply.status(404).send({ message: 'Not found' });
			if (isS3Path(path)) {
				try {
					await statS3File(path);
				} catch (error) {
					if (isS3Error(error, 404)) return reply.status(404).send({ message: 'Not found' });
					throw error;
				}
			} else if (!(await stat(join(rootPath, filename)).catch(() => undefined))?.isFile()) {
				return reply.status(404).send({ message: 'Not found' });
			}
			if (!canPreviewVideo(filename, identifier)) {
				return reply.status(404).send({ message: 'Not found' });
			}
			const name = `thumbnails/${identifier}.webp`;
			const thumbnail = getPath(name);
			if (!thumbnail) return reply.status(404).send({ message: 'Not found' });
			if (isS3Path(thumbnail)) return sendS3Media(request, reply, thumbnail, name);
			return reply.sendFile(name);
		},
	);

	// Validate here: wildcard routing and allowedPath trigger directory scans for path spelling.
	app.get<{ Params: { '*': string } }>('/api/media/*', { schema: { hide: true } }, async (request, reply) => {
		const pathName = request.params['*'];
		if (!mediaFilename.test(pathName) && !/^thumbnails\/[A-Za-z0-9_-]+\.(?:webp|webm)$/.test(pathName)) {
			reply.callNotFound();
			return reply;
		}
		const path = getPath(pathName);
		if (!path) {
			reply.callNotFound();
			return reply;
		}
		if (isS3Path(path)) return sendS3Media(request, reply, path, pathName);
		return reply.sendFile(pathName);
	});
};

function sendValidators(reply: FastifyReply, { ETag, LastModified }: Awaited<ReturnType<typeof statS3File>>) {
	if (ETag) reply.header('etag', ETag);
	if (LastModified) reply.header('last-modified', LastModified.toUTCString());
}

function matchesEtag(condition: string, etag: string | undefined, weak = false) {
	return condition.split(',').some((value) => {
		const tag = value.trim();
		return tag === '*' || (weak ? tag.replace(/^W\//, '') === etag : tag === etag);
	});
}

function modifiedAfter(date: string, lastModified: Date | undefined) {
	return lastModified !== undefined && lastModified.getTime() > Date.parse(date);
}

async function sendS3Media(request: FastifyRequest, reply: FastifyReply, path: string, filename: string) {
	const headers = request.headers;
	const preview = request.query as { preview?: string };
	const contentType =
		preview.preview === 'pdf' && !filename.startsWith('thumbnails/')
			? 'application/pdf'
			: (mime.getType(filename) ?? 'application/octet-stream');
	let range = /^bytes=(?:\d+-\d*|-\d+)$/.test(headers.range ?? '') ? headers.range : undefined;
	try {
		if (
			request.method === 'HEAD' ||
			headers['if-none-match'] ||
			headers['if-modified-since'] ||
			headers['if-match'] ||
			headers['if-unmodified-since'] ||
			(range && headers['if-range'])
		) {
			const head = await statS3File(path);
			const { ETag, LastModified, ContentLength } = head;
			sendValidators(reply, head);
			const ifMatch = headers['if-match'];
			const ifUnmodified = headers['if-unmodified-since'];
			if (ifMatch ? !matchesEtag(ifMatch, ETag) : ifUnmodified && modifiedAfter(ifUnmodified, LastModified)) {
				return await reply.code(412).send();
			}
			const ifNoneMatch = headers['if-none-match'];
			const ifModified = headers['if-modified-since'];
			if (
				ifNoneMatch
					? matchesEtag(ifNoneMatch, ETag, true)
					: ifModified && LastModified && LastModified.getTime() <= Date.parse(ifModified)
			) {
				return await reply.code(304).send();
			}
			if (request.method === 'HEAD') {
				if (ContentLength !== undefined) reply.header('content-length', ContentLength);
				return await reply.type(contentType).header('accept-ranges', 'bytes').send(Readable.from([]));
			}
			const ifRange = headers['if-range'];
			if (
				ifRange &&
				(typeof ifRange !== 'string' || (ifRange !== ETag && LastModified?.getTime() !== Date.parse(ifRange)))
			) {
				range = undefined;
			}
		}

		const data = await readS3File(path, range);
		sendValidators(reply, data);
		if (data.ContentLength !== undefined) reply.header('content-length', data.ContentLength);
		if (data.ContentRange) reply.code(206).header('content-range', data.ContentRange);
		return await reply.type(contentType).header('accept-ranges', 'bytes').send(data.body);
	} catch (error) {
		if (isS3Error(error, 404)) {
			reply.callNotFound();
			return reply;
		}
		if (isS3Error(error, 416)) {
			const { ContentLength } = await statS3File(path);
			if (ContentLength !== undefined) reply.header('content-range', `bytes */${ContentLength}`);
			return reply.code(416).send();
		}
		throw error;
	}
}
