import { eq, inArray, or } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { files, quarantineFiles } from '@/db/schema/files.ts';
import { folders, filesToFolders } from '@/db/schema/folders.ts';
import { tags, filesToTags } from '@/db/schema/tags.ts';
import { users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { forbiddenSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { userPostPurgeParamsSchema } from '@/schemas/users.ts';
import { assertPermissionDominance } from '@/util/adminAccess.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { getUserAuthorization } from '@/util/authz.ts';
import { bumpRevision, bumpViewerResources, getFolderRevisionKey, getTagRevisionKey } from '@/util/cache.ts';
import { removeDeletedFiles } from '@/util/fileStorage.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/users/:uuid/purge',
		{
			schema: {
				params: userPostPurgeParamsSchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					403: forbiddenSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Users'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { permissions } = request;

			if (!permissions?.canManageUsers || !permissions?.canManageFiles) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbUser = db
				.select({
					id: users.id,
				})
				.from(users)
				.where(eq(users.uuid, uuid))
				.get();

			if (!dbUser) {
				return reply.status(404).send({ message: 'User not found' });
			}

			assertPermissionDominance(permissions, getUserAuthorization(dbUser.id).permissions, 'user');

			const ownedFiles = db.select({ id: files.id }).from(files).where(eq(files.user_id, dbUser.id));
			const affectedFolders = db
				.selectDistinct({ uuid: folders.uuid })
				.from(folders)
				.leftJoin(filesToFolders, eq(folders.id, filesToFolders.folder_id))
				.where(or(eq(folders.user_id, dbUser.id), inArray(filesToFolders.file_id, ownedFiles)))
				.all();
			const affectedTags = db
				.selectDistinct({ uuid: tags.uuid })
				.from(tags)
				.leftJoin(filesToTags, eq(tags.id, filesToTags.tag_id))
				.where(or(eq(tags.user_id, dbUser.id), inArray(filesToTags.file_id, ownedFiles)))
				.all();
			const [filesToDeleteFromDisk, filesToDeleteFromQuarantineDisk] = db.transaction((tx) => {
				const fileIds = tx
					.select({ id: files.id })
					.from(files)
					.where(eq(files.user_id, dbUser.id))
					.all()
					.map((file) => file.id);
				const filesToDeleteFromQuarantineDisk = fileIds.length
					? tx
							.select({ path: quarantineFiles.path })
							.from(quarantineFiles)
							.where(inArray(quarantineFiles.file_id, fileIds))
							.all()
					: [];
				const filesToDeleteFromDisk = tx
					.delete(files)
					.where(eq(files.user_id, dbUser.id))
					.returning({ identifier: files.identifier, path: files.path })
					.all();
				tx.delete(folders).where(eq(folders.user_id, dbUser.id)).run();
				tx.delete(tags).where(eq(tags.user_id, dbUser.id)).run();

				return [filesToDeleteFromDisk, filesToDeleteFromQuarantineDisk];
			});

			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.USER_CONTENT_PURGED,
				targetType: 'user',
				targetUuid: uuid,
				metadata: { filesCount: filesToDeleteFromDisk.length },
			});
			// Shared collections and administrator views may also contain the deleted files.
			await Promise.all(
				db
					.select({ id: users.id })
					.from(users)
					.all()
					.map(async (viewer) => {
						await bumpViewerResources(viewer.id);
						await bumpRevision(
							...affectedFolders.map((folder) => getFolderRevisionKey(viewer.id, folder.uuid)),
							...affectedTags.map((tag) => getTagRevisionKey(viewer.id, tag.uuid)),
						);
					}),
			);
			await removeDeletedFiles(filesToDeleteFromDisk, filesToDeleteFromQuarantineDisk);

			return reply.status(204).send();
		},
	);
};

export default route;
