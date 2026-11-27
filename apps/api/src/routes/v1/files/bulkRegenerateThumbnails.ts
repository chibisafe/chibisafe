import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import {
	bulkFilesRegenerateThumbnailsBodySchema,
	bulkFilesRegenerateThumbnailsResponseSchema,
} from '@/schemas/files.ts';
import { generateThumbnails } from '@/util/generateThumbnails.ts';
import { invalidateQuarantineViews } from '@/util/quarantine.ts';
import { emitServerEvent } from '@/util/serverEvents.ts';
import { getSetting } from '@/util/settings.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.post(
		'/api/v1/files/bulk-regenerate-thumbnails',
		{
			schema: {
				body: bulkFilesRegenerateThumbnailsBodySchema,
				response: {
					200: bulkFilesRegenerateThumbnailsResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Files'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { userId, permissions } = request;
			const uuids = [...new Set(request.body.uuids)];
			const selected = db
				.select({
					id: files.id,
					uuid: files.uuid,
					ownerId: files.user_id,
					identifier: files.identifier,
					filename: files.filename,
					metadataId: fileMetadata.id,
					mimeType: fileMetadata.mime_type,
					quarantineId: quarantineFiles.id,
				})
				.from(files)
				.leftJoin(fileMetadata, eq(fileMetadata.file_id, files.id))
				.leftJoin(quarantineFiles, eq(quarantineFiles.file_id, files.id))
				.where(and(inArray(files.uuid, uuids), permissions?.canManageFiles ? undefined : eq(files.user_id, userId!)))
				.all();
			if (selected.length !== uuids.length)
				return reply.status(404).send({ message: 'One or more files were not found or cannot be managed.' });
			if (!(await getSetting('thumbnailGenerationEnabled')))
				return reply.status(400).send({ message: 'Thumbnail generation is disabled for this library.' });
			const result = { regenerated: [] as string[], failed: [] as string[], skipped: [] as string[] };
			const attempted: number[] = [];
			try {
				for (const file of selected) {
					const isImageFile = file.mimeType?.startsWith('image/') ?? false;
					const isVideoFile = file.mimeType?.startsWith('video/') ?? false;
					if (file.quarantineId || !file.metadataId || (!isImageFile && !isVideoFile)) {
						result.skipped.push(file.uuid);
						continue;
					}
					attempted.push(file.id);
					try {
						const success = await generateThumbnails({
							isImageFile,
							isVideoFile,
							filename: file.filename,
							identifier: file.identifier,
							fileMetadataId: file.metadataId,
						});
						(success ? result.regenerated : result.failed).push(file.uuid);
					} catch (error) {
						request.log.error({ error, fileUuid: file.uuid }, 'Thumbnail regeneration failed');
						result.failed.push(file.uuid);
					}
				}
			} finally {
				if (attempted.length) await invalidateQuarantineViews(attempted);
			}
			for (const file of selected) {
				if (result.skipped.includes(file.uuid)) continue;
				for (const recipient of new Set([userId!, file.ownerId])) {
					if (recipient === null) continue;
					emitServerEvent(
						recipient,
						result.regenerated.includes(file.uuid) ? 'file.postProcessing.completed' : 'file.postProcessing.failed',
						{ uuid: file.uuid, identifier: file.identifier, filename: file.filename },
					);
				}
			}
			return reply.send(result);
		},
	);
};
export default route;
