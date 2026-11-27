import { and, desc, eq, ne } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { folders, usersToFolders } from '@/db/schema/folders.ts';
import { users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import {
	folderDeleteCollaboratorsParamsSchema,
	folderGetCollaboratorsParamsSchema,
	folderGetCollaboratorsResponseSchema,
	folderPutCollaboratorsBodySchema,
	folderPutCollaboratorsParamsSchema,
	folderPutCollaboratorsResponseSchema,
} from '@/schemas/folders.ts';
import { bumpRevision, getFoldersRevisionKey, getFolderRevisionKey, getFilesRevisionKey } from '@/util/cache.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.put(
		'/api/v1/folders/:uuid/collaborators',
		{
			schema: {
				params: folderPutCollaboratorsParamsSchema,
				body: folderPutCollaboratorsBodySchema,
				response: {
					200: folderPutCollaboratorsResponseSchema,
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
			const collaborator = request.body;
			const { userId } = request;

			const dbFolder = db
				.select({ id: folders.id })
				.from(folders)
				.where(and(eq(folders.user_id, userId!), eq(folders.uuid, uuid)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const dbUser = db
				.select({ id: users.id })
				.from(users)
				.where(
					'uuid' in collaborator
						? eq(users.uuid, collaborator.uuid)
						: eq(users.username, collaborator.username.toLowerCase()),
				)
				.get();

			if (!dbUser) {
				return reply.status(404).send({ message: 'User not found' });
			}

			if (dbUser.id === userId) {
				return reply.status(400).send({ message: 'You cannot add yourself as a collaborator' });
			}

			db.insert(usersToFolders)
				.values({
					user_id: dbUser.id,
					folder_id: dbFolder.id,
				})
				.onConflictDoNothing()
				.run();

			await bumpRevision(
				getFoldersRevisionKey(dbUser.id),
				getFolderRevisionKey(dbUser.id, uuid),
				getFilesRevisionKey(dbUser.id),
			);

			const result = db
				.select({
					user: {
						uuid: users.uuid,
						username: users.username,
					},
					createdAt: usersToFolders.created_at,
					updatedAt: usersToFolders.updated_at,
				})
				.from(usersToFolders)
				.leftJoin(users, eq(users.id, usersToFolders.user_id))
				.innerJoin(folders, eq(folders.id, usersToFolders.folder_id))
				.where(and(eq(usersToFolders.folder_id, dbFolder.id), ne(usersToFolders.user_id, userId!)))
				.all();

			return reply.send(
				result.map((collaborator) => ({
					...collaborator,
					user:
						collaborator.user?.uuid && collaborator.user.username !== null
							? { ...collaborator.user, username: collaborator.user.username }
							: null,
				})),
			);
		},
	);

	app.get(
		'/api/v1/folders/:uuid/collaborators',
		{
			schema: {
				params: folderGetCollaboratorsParamsSchema,
				response: {
					200: folderGetCollaboratorsResponseSchema,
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
				.select({ id: folders.id, userId: folders.user_id })
				.from(folders)
				.where(and(eq(folders.user_id, userId!), eq(folders.uuid, uuid)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const result = db
				.select({
					user: {
						uuid: users.uuid,
						username: users.username,
					},
					createdAt: usersToFolders.created_at,
					updatedAt: usersToFolders.updated_at,
				})
				.from(usersToFolders)
				.leftJoin(users, eq(users.id, usersToFolders.user_id))
				.where(and(eq(usersToFolders.folder_id, dbFolder.id), ne(usersToFolders.user_id, userId!)))
				.orderBy(desc(usersToFolders.created_at))
				.all();

			return reply.send(
				result.map((collaborator) => ({
					...collaborator,
					user:
						collaborator.user?.uuid && collaborator.user.username !== null
							? { ...collaborator.user, username: collaborator.user.username }
							: null,
				})),
			);
		},
	);

	app.delete(
		'/api/v1/folders/:uuid/collaborators/:collaboratorUuid',
		{
			schema: {
				params: folderDeleteCollaboratorsParamsSchema,
				response: {
					204: { description: 'No content' },
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid, collaboratorUuid } = request.params;
			const { userId } = request;

			const dbFolder = db
				.select({ id: folders.id, userId: folders.user_id })
				.from(folders)
				.where(eq(folders.uuid, uuid))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const membership = db
				.select()
				.from(usersToFolders)
				.where(and(eq(usersToFolders.folder_id, dbFolder.id), eq(usersToFolders.user_id, userId!)))
				.get();
			if (dbFolder.userId !== userId && !membership) return reply.status(404).send({ message: 'Folder not found' });

			const dbUser = db.select({ id: users.id }).from(users).where(eq(users.uuid, collaboratorUuid)).get();

			if (!dbUser) {
				return reply.status(404).send({ message: 'User not found' });
			}

			if (dbFolder.userId === userId && dbUser.id === userId) {
				return reply.status(400).send({ message: 'You cannot remove yourself from the folder' });
			}

			if (dbFolder.userId !== userId && dbUser.id !== userId) {
				return reply.status(400).send({ message: 'You cannot remove other users from the folder' });
			}

			db.delete(usersToFolders)
				.where(and(eq(usersToFolders.user_id, dbUser.id), eq(usersToFolders.folder_id, dbFolder.id)))
				.run();

			await bumpRevision(
				getFoldersRevisionKey(dbUser.id),
				getFolderRevisionKey(dbUser.id, uuid),
				getFilesRevisionKey(dbUser.id),
			);

			return reply.status(204).send();
		},
	);
};

export default route;
