import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { fileMetadata, files } from '@/db/schema/files.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { ipBanMiddleware } from '@/middlewares/ipBan.ts';
import { badRequestSchema, forbiddenSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { MCP_UPLOAD_MAX_BYTES, mcpUploadInputSchema, mcpUploadResponseSchema } from '@/schemas/mcpUpload.ts';
import { z } from '@/schemas/zod.ts';
import { downloadUpload, UploadDownloadError } from '@/util/downloadUpload.ts';
import { finalizeUpload, schedulePostProcessing, UploadPolicyError } from '@/util/processFile.ts';
import { currentRequestPermissions } from '@/util/requestAuthorization.ts';
import { getSetting } from '@/util/settings.ts';
import { invalidateUploadCompletionCache } from '@/util/uploadCache.ts';

const filenameSchema = z
	.string()
	.trim()
	.min(1)
	.max(255)
	.regex(/^[^/\\\0\r\n]+$/);

class UploadAuthorizationError extends Error {}

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(ipBanMiddleware);
	await app.register(authMiddleware);
	let activeUploads = 0;
	const activeByUser = new Map<number | undefined, number>();
	app.post(
		'/api/v1/upload-from-url',
		{
			config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
			schema: {
				body: mcpUploadInputSchema,
				response: {
					200: mcpUploadResponseSchema,
					201: mcpUploadResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					413: badRequestSchema,
					429: badRequestSchema,
				},
				tags: ['Upload'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			reply.header('cache-control', 'no-store');
			if (!request.permissions?.canUploadFiles)
				return reply.status(403).send({ message: 'Upload permission is required.' });
			const input = request.body;
			let filename: string;
			try {
				const candidate =
					input.filename ??
					input.file.file_name ??
					decodeURIComponent(new URL(input.file.download_url).pathname.split('/').at(-1) ?? '');
				filename = filenameSchema.parse(candidate);
			} catch {
				return reply
					.status(400)
					.send({ message: 'Provide a filename, including its extension, without path separators.' });
			}
			const userActive = activeByUser.get(request.userId) ?? 0;
			if (activeUploads >= 4 || userActive >= 2)
				return reply.header('retry-after', '5').status(429).send({ message: 'URL uploads are busy. Retry later.' });
			activeUploads++;
			activeByUser.set(request.userId, userActive + 1);
			try {
				const directory = await mkdtemp(join(tmpdir(), 'files-remote-upload-'));
				const path = join(directory, 'download');
				try {
					let uploaded: z.output<typeof mcpUploadResponseSchema>;
					let status: 200 | 201;
					try {
						const maxBytes = Math.min(MCP_UPLOAD_MAX_BYTES, await getSetting('uploadMaxSize'));
						await downloadUpload({ url: input.file.download_url, path, maxBytes });
						if (!currentRequestPermissions(request)?.canUploadFiles)
							throw new UploadAuthorizationError('Upload authorization expired or was revoked.');
						const result = await finalizeUpload({
							tempFilePath: path,
							originalFilename: filename,
							source: input.source,
							sourceCreator: input.sourceCreator,
							sourceCreatorUrl: input.sourceCreatorUrl,
							sourceTitle: input.sourceTitle,
							sourceNotes: input.sourceNotes,
							sourcePublishedDate: input.sourcePublishedDate,
							userId: request.userId,
							ip: request.ip,
						});
						if (!result.isDuplicate) {
							await invalidateUploadCompletionCache({ userId: request.userId });
							if (result.inserted)
								schedulePostProcessing({
									inserted: result.inserted,
									fileType: result.fileType,
									filename: result.filename,
									identifier: result.identifier,
									userId: request.userId,
									uuid: result.uuid,
								});
						}
						const metadata = db
							.select({ mimeType: fileMetadata.mime_type, size: fileMetadata.size })
							.from(files)
							.innerJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
							.where(eq(files.uuid, result.uuid))
							.get();
						if (!metadata) throw new Error('Uploaded file metadata is missing');
						status = result.isDuplicate ? 200 : 201;
						uploaded = {
							uuid: result.uuid,
							identifier: result.identifier,
							filename: result.filename,
							fileMetadata: metadata,
						};
					} finally {
						await rm(directory, { recursive: true, force: true });
					}
					return await reply.status(status).send(uploaded);
				} catch (error) {
					if (error instanceof UploadAuthorizationError)
						return await reply.status(403).send({ message: error.message });
					if (error instanceof UploadDownloadError || error instanceof UploadPolicyError)
						return await reply.status(error.statusCode).send({ message: error.message });
					throw error;
				}
			} finally {
				activeUploads--;
				const remaining = (activeByUser.get(request.userId) ?? 1) - 1;
				if (remaining) activeByUser.set(request.userId, remaining);
				else activeByUser.delete(request.userId);
			}
		},
	);
};

export default route;
