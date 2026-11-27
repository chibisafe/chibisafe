import { and, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { folders, filesToFolders, usersToFolders, folderShare } from '@/db/schema/folders.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import {
	folderPatchBodySchema,
	folderPatchParamsSchema,
	folderPatchResponseSchema,
	folderGetResponseSchema,
	folderDeleteParamsSchema,
	folderGetParamsSchema,
} from '@/schemas/folders.ts';
import {
	bumpRevision,
	createResponseCacheKey,
	getCachedValue,
	getFolderRevisionKey,
	getFoldersRevisionKey,
	getRevisionToken,
	getViewerScope,
	sendJsonResponse,
} from '@/util/cache.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.get(
		'/api/v1/folders/:uuid',
		{
			schema: {
				params: folderGetParamsSchema,
				response: {
					200: folderGetResponseSchema,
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
			const cacheKey = createResponseCacheKey({
				scope: getViewerScope(userId),
				route: '/api/v1/folders/:uuid',
				query: { uuid },
				revisions: await getRevisionToken(getFoldersRevisionKey(userId), getFolderRevisionKey(userId, uuid)),
			});

			const payload = await getCachedValue({
				cacheKey,
				logger: request.log,
				load: () => {
					const dbFolder = db
						.select({
							uuid: folders.uuid,
							name: folders.name,
							description: folders.description,
							isNSFW: folders.is_nsfw,
							isOwner: sql<boolean>`(${folders.user_id} = ${userId})`.mapWith(Boolean),
							createdAt: folders.created_at,
							updatedAt: folders.updated_at,
						})
						.from(usersToFolders)
						.innerJoin(folders, eq(folders.id, usersToFolders.folder_id))
						.where(and(eq(usersToFolders.user_id, userId!), eq(folders.uuid, uuid)))
						.get();

					if (!dbFolder) {
						return null;
					}

					return dbFolder;
				},
			});

			if (!payload) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			return sendJsonResponse({
				audience: 'private',
				cacheKey,
				logger: request.log,
				payload,
				reply,
				request,
			});
		},
	);

	app.patch(
		'/api/v1/folders/:uuid',
		{
			schema: {
				params: folderPatchParamsSchema,
				body: folderPatchBodySchema,
				response: {
					200: folderPatchResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { name, description, isNSFW } = request.body;
			const { userId } = request;

			const dbFolder = db
				.select({ id: folders.id })
				.from(folders)
				.where(and(eq(folders.user_id, userId!), eq(folders.uuid, uuid)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const updates: Partial<typeof folders.$inferInsert> = {};
			if (name) updates.name = name;
			if (description !== undefined) updates.description = description;
			if (isNSFW !== undefined) updates.is_nsfw = isNSFW;
			if (Object.keys(updates).length === 0) {
				return reply.status(400).send({ message: 'At least one folder field is required' });
			}

			let returningFolder;
			try {
				returningFolder = db
					.update(folders)
					.set(updates)
					.where(and(eq(folders.user_id, userId!), eq(folders.id, dbFolder.id)))
					.returning({
						uuid: folders.uuid,
						name: folders.name,
						description: folders.description,
						isNSFW: folders.is_nsfw,
						isOwner: sql<boolean>`(${folders.user_id} = ${userId})`.mapWith(Boolean),
						createdAt: folders.created_at,
						updatedAt: folders.updated_at,
					})
					.get();
			} catch (error) {
				const cause = error instanceof Error ? (error.cause ?? error) : error;
				if (
					typeof cause === 'object' &&
					cause !== null &&
					'code' in cause &&
					cause.code === 'SQLITE_CONSTRAINT_UNIQUE'
				) {
					return reply.status(400).send({ message: 'A folder with this name already exists.' });
				}
				throw error;
			}

			if (returningFolder) {
				await bumpRevision(getFoldersRevisionKey(userId), getFolderRevisionKey(userId, uuid));
				return reply.send(returningFolder);
			}

			return reply.status(500).send({ message: 'Internal Server Error' });
		},
	);

	app.delete(
		'/api/v1/folders/:uuid',
		{
			schema: {
				params: folderDeleteParamsSchema,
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
				.select({ id: folders.id })
				.from(folders)
				.where(and(eq(folders.user_id, userId!), eq(folders.uuid, uuid)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			db.transaction((tx) => {
				tx.delete(folders).where(eq(folders.id, dbFolder.id)).run();
				tx.delete(usersToFolders).where(eq(usersToFolders.folder_id, dbFolder.id)).run();
				tx.delete(filesToFolders).where(eq(filesToFolders.folder_id, dbFolder.id)).run();
				tx.delete(folderShare).where(eq(folderShare.folder_id, dbFolder.id)).run();
			});
			await bumpRevision(getFoldersRevisionKey(userId), getFolderRevisionKey(userId, uuid));

			return reply.status(204).send();
		},
	);
};

export default route;
