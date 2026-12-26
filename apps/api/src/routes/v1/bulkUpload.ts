import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { files as storedFiles } from '@/db/schema/files.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { ipBanMiddleware } from '@/middlewares/ipBan.ts';
import { badRequestSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import {
	bulkUploadPostBodySchema,
	bulkUploadPostHeadersSchema,
	bulkUploadPostResponseSchema,
} from '@/schemas/upload.ts';
import { enqueueWebhook } from '@/services/webhooks.ts';
import { removeDeletedFiles, unlinkIfExists } from '@/util/fileStorage.ts';
import { multipartValidatorCompiler } from '@/util/multipartValidator.ts';
import {
	finalizeUpload,
	postProcessFile,
	resolveUploadTargets,
	UploadPolicyError,
	UploadTargetAccessError,
} from '@/util/processFile.ts';
import { getSetting } from '@/util/settings.ts';
import { invalidateUploadCompletionCache } from '@/util/uploadCache.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(ipBanMiddleware);
	await app.register(authMiddleware, { passThrough: true });

	app.post(
		'/api/v1/bulk-upload',
		{
			schema: {
				headers: bulkUploadPostHeadersSchema,
				body: bulkUploadPostBodySchema,
				response: {
					201: bulkUploadPostResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					413: badRequestSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Upload'],
			} satisfies FastifyZodOpenApiSchema,
			validatorCompiler: multipartValidatorCompiler,
		},
		async (request, reply) => {
			const { headers, userId, ip, permissions } = request;

			const canUpload =
				userId === undefined ? await getSetting('anonymousUploadsEnabled') : permissions?.canUploadFiles;
			if (!canUpload) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const files = request.files();

			const folderUuid = headers['chibi-folder-uuid'];
			const tagUuid = headers['chibi-tag-uuid'];

			let folderId: number | undefined;
			let tagId: number | undefined;
			try {
				const targets = await resolveUploadTargets({ folderUuid, tagUuid, userId });
				folderId = targets.folderId;
				tagId = targets.tagId;
			} catch (error) {
				if (error instanceof UploadTargetAccessError) {
					return reply.status(error.statusCode).send({ message: error.message });
				}

				throw error;
			}

			const result: { uuid: string; identifier: string; filename: string }[] = [];
			const postProcessTasks: Parameters<typeof postProcessFile>[0][] = [];
			const notifications: Parameters<typeof enqueueWebhook>[] = [];
			const createdFileIds: number[] = [];
			let currentTempPath: string | undefined;

			try {
				for await (const file of files) {
					currentTempPath = `../../uploads/tmp/${ulid()}`;
					await pipeline(file.file, createWriteStream(currentTempPath, { flags: 'wx' }));
					if (file.file.truncated) {
						throw new UploadPolicyError('File is too large', 413);
					}

					const finalized = await finalizeUpload({
						notify: (...event) => {
							notifications.push(event);
						},
						tempFilePath: currentTempPath,
						originalFilename: file.filename,
						folderId,
						tagId,
						userId,
						ip,
					});
					currentTempPath = undefined;
					result.push({ uuid: finalized.uuid, identifier: finalized.identifier, filename: finalized.filename });

					if (!finalized.isDuplicate && finalized.inserted) {
						createdFileIds.push(finalized.inserted.fileId);
						postProcessTasks.push({
							fileId: finalized.inserted.fileId,
							fileMetadataId: finalized.inserted.fileMetadataId,
							fileType: finalized.fileType,
							filename: finalized.filename,
							identifier: finalized.identifier,
							userId,
							uuid: finalized.uuid,
						});
					}
				}
			} catch (error) {
				if (currentTempPath) await unlinkIfExists(currentTempPath);
				if (createdFileIds.length > 0) {
					const removed = db
						.delete(storedFiles)
						.where(inArray(storedFiles.id, createdFileIds))
						.returning({ identifier: storedFiles.identifier, path: storedFiles.path })
						.all();
					await removeDeletedFiles(removed, []);
				}
				if (error instanceof UploadPolicyError || error instanceof UploadTargetAccessError) {
					return reply.status(error.statusCode).send({ message: error.message });
				}
				throw error;
			}

			if (postProcessTasks.length > 0) {
				db.transaction(() => {
					for (const event of notifications) enqueueWebhook(...event);
				});
				await invalidateUploadCompletionCache({ folderUuid, tagUuid, userId });
			}

			if (!result.length) {
				return reply.status(400).send({ message: 'No files selected' });
			}

			if (postProcessTasks.length > 0) {
				const concurrency = await getSetting('postProcessingConcurrency');
				(async () => {
					for (let i = 0; i < postProcessTasks.length; i += concurrency) {
						const batch = postProcessTasks.slice(i, i + concurrency);
						await Promise.allSettled(
							batch.map(async (task) =>
								postProcessFile(task).catch((error: unknown) => console.error('Failed to post-process file', error)),
							),
						);
					}
				})();
			}

			return reply.status(201).send(result);
		},
	);
};

export default route;
