import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { files, quarantineFiles } from '@/db/schema/files.ts';
import { filesToFolders, folders } from '@/db/schema/folders.ts';
import { filesToTags, tags } from '@/db/schema/tags.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { filesBulkDeleteBodySchema } from '@/schemas/files.ts';
import { enqueueWebhook } from '@/services/webhooks.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import {
	bumpRevision,
	getFilesRevisionKey,
	getFolderRevisionKey,
	getFoldersRevisionKey,
	getTagRevisionKey,
	getTagsRevisionKey,
	getViewerRevisionKey,
} from '@/util/cache.ts';
import { removeDeletedFiles } from '@/util/fileStorage.ts';
import { invalidateQuarantineViews } from '@/util/quarantine.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/files/bulk-delete',
		{
			schema: {
				body: filesBulkDeleteBodySchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Files'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { userId, permissions } = request;
			const { uuids } = request.body;
			const requestedUuids = [...new Set(uuids)];
			const affectedFiles = db
				.select({ id: files.id })
				.from(files)
				.where(
					and(
						permissions?.canManageFiles ? undefined : eq(files.user_id, userId!),
						inArray(files.uuid, requestedUuids),
					),
				)
				.all();
			if (affectedFiles.length !== requestedUuids.length) {
				return reply.status(404).send({ message: 'One or more selected files were not found or are unavailable' });
			}
			const affectedFileIds = affectedFiles.map((file) => file.id);
			const affectedFolders =
				affectedFileIds.length > 0
					? db
							.selectDistinct({ uuid: folders.uuid })
							.from(filesToFolders)
							.innerJoin(folders, eq(filesToFolders.folder_id, folders.id))
							.where(inArray(filesToFolders.file_id, affectedFileIds))
							.all()
					: [];
			const affectedTags =
				affectedFileIds.length > 0
					? db
							.selectDistinct({ uuid: tags.uuid })
							.from(filesToTags)
							.innerJoin(tags, eq(filesToTags.tag_id, tags.id))
							.where(inArray(filesToTags.file_id, affectedFileIds))
							.all()
					: [];

			const [filesToDeleteFromDisk, filesToDeleteFromQuarantineDisk] = db.transaction((tx) => {
				const filesToDeleteFromQuarantineDisk = affectedFileIds.length
					? tx
							.select({ path: quarantineFiles.path })
							.from(quarantineFiles)
							.where(inArray(quarantineFiles.file_id, affectedFileIds))
							.all()
					: [];
				for (const uuid of requestedUuids) enqueueWebhook('file.deleted', uuid);
				const filesToDeleteFromDisk = tx
					.delete(files)
					.where(
						and(
							permissions?.canManageFiles ? undefined : eq(files.user_id, userId!),
							inArray(files.uuid, requestedUuids),
						),
					)
					.returning({ identifier: files.identifier, path: files.path })
					.all();

				return [filesToDeleteFromDisk, filesToDeleteFromQuarantineDisk];
			});

			await invalidateQuarantineViews(affectedFileIds, affectedFolders, affectedTags);
			for (const uuid of requestedUuids)
				recordAuditLogFromRequest(request, {
					action: AUDIT_ACTIONS.FILE_DELETED,
					targetType: 'file',
					targetUuid: uuid,
				});
			await removeDeletedFiles(filesToDeleteFromDisk, filesToDeleteFromQuarantineDisk);

			await bumpRevision(
				getViewerRevisionKey(userId),
				getFilesRevisionKey(userId),
				getFoldersRevisionKey(userId),
				getTagsRevisionKey(userId),
				...affectedFolders.map((folder) => getFolderRevisionKey(userId, folder.uuid)),
				...affectedTags.map((tag) => getTagRevisionKey(userId, tag.uuid)),
			);

			return reply.status(204).send();
		},
	);
};

export default route;
