import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { folders, filesToFolders, usersToFolders } from '@/db/schema/folders.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { folderBulkDeleteBodySchema } from '@/schemas/folders.ts';
import { bumpRevision, getFolderRevisionKey, getFoldersRevisionKey } from '@/util/cache.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/folders/bulk-delete',
		{
			schema: {
				body: folderBulkDeleteBodySchema,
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
			const { uuids } = request.body;
			const { userId, permissions } = request;

			const deleted = db.transaction((tx) => {
				const foldersToDeleteFromDb = tx
					.delete(folders)
					.where(
						and(permissions?.canManageFolders ? undefined : eq(folders.user_id, userId!), inArray(folders.uuid, uuids)),
					)
					.returning({ id: folders.id, uuid: folders.uuid })
					.all();

				const folderIds = foldersToDeleteFromDb.map((folders) => folders.id);
				tx.delete(usersToFolders).where(inArray(usersToFolders.folder_id, folderIds)).run();
				tx.delete(filesToFolders).where(inArray(filesToFolders.folder_id, folderIds)).run();
				return foldersToDeleteFromDb;
			});

			if (deleted.length)
				await bumpRevision(
					getFoldersRevisionKey(userId),
					...deleted.map(({ uuid }) => getFolderRevisionKey(userId, uuid)),
				);

			return reply.status(204).send();
		},
	);
};

export default route;
