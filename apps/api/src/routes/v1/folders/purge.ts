import { rm } from 'node:fs/promises';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { files, quarantineFiles } from '@/db/schema/files.ts';
import { filesToFolders, folders } from '@/db/schema/folders.ts';
import { filesToTags, tags } from '@/db/schema/tags.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { folderPostPurgeParamsSchema } from '@/schemas/folders.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { removeDeletedFiles } from '@/util/fileStorage.ts';
import { invalidateQuarantineViews } from '@/util/quarantine.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/folders/:uuid/purge',
		{
			schema: {
				params: folderPostPurgeParamsSchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { userId } = request;

			const dbFolder = db
				.select({ id: folders.id, name: folders.name })
				.from(folders)
				.where(and(eq(folders.uuid, uuid), eq(folders.user_id, userId!)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const [filesToDeleteFromDisk, filesToDeleteFromQuarantineDisk, affectedTags] = db.transaction((tx) => {
				const filesToDeleteFromDisk = tx
					.select({ id: files.id, identifier: files.identifier, path: files.path })
					.from(filesToFolders)
					.innerJoin(files, eq(filesToFolders.file_id, files.id))
					.where(
						and(
							eq(filesToFolders.folder_id, dbFolder.id),
							eq(files.user_id, userId!),
							sql`NOT EXISTS (SELECT 1 FROM files_to_folders AS other WHERE other.file_id = ${files.id} AND other.folder_id <> ${dbFolder.id})`,
						),
					)
					.all();
				const fileIds = filesToDeleteFromDisk.map((file) => file.id);
				const filesToDeleteFromQuarantineDisk = fileIds.length
					? tx
							.select({ path: quarantineFiles.path })
							.from(quarantineFiles)
							.where(inArray(quarantineFiles.file_id, fileIds))
							.all()
					: [];
				const affectedTags = tx
					.selectDistinct({ uuid: tags.uuid })
					.from(tags)
					.innerJoin(filesToTags, eq(tags.id, filesToTags.tag_id))
					.where(inArray(filesToTags.file_id, fileIds))
					.all();
				tx.delete(files).where(inArray(files.id, fileIds)).run();
				tx.delete(folders).where(eq(folders.id, dbFolder.id)).run();

				return [filesToDeleteFromDisk, filesToDeleteFromQuarantineDisk, affectedTags] as const;
			});

			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.FOLDER_PURGED,
				targetType: 'folder',
				targetUuid: uuid,
				metadata: { name: dbFolder.name, filesCount: filesToDeleteFromDisk.length },
			});
			await invalidateQuarantineViews(
				filesToDeleteFromDisk.map((file) => file.id),
				[{ uuid }],
				affectedTags,
			);
			await Promise.all([
				removeDeletedFiles(filesToDeleteFromDisk, filesToDeleteFromQuarantineDisk),
				rm(`../../uploads/zips/${uuid}/files_export.zip`, { force: true }),
			]);

			return reply.status(204).send();
		},
	);
};

export default route;
