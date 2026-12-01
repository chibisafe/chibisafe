import { and, desc, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { folderShare, folders } from '@/db/schema/folders.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import {
	folderDeleteShareParamsSchema,
	folderGetShareParamsSchema,
	folderGetShareResponseSchema,
	folderPatchShareBodySchema,
	folderPatchShareParamsSchema,
	folderPatchShareResponseSchema,
	folderPostShareBodySchema,
	folderPostShareParamsSchema,
	folderPostShareResponseSchema,
} from '@/schemas/folders.ts';
import { generateIdentifier } from '@/util/generateIdentifier.ts';
import { lowercaseUrlAlphabet } from '@/util/nanoidLowercaseUrlAlphabet.ts';
import { getSetting } from '@/util/settings.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/folders/:uuid/share',
		{
			schema: {
				params: folderPostShareParamsSchema,
				body: folderPostShareBodySchema,
				response: {
					200: folderPostShareResponseSchema,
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
			const { expiresAt, allowZipDownload } = request.body;
			const { userId, permissions } = request;
			const expiresAtDate = expiresAt ? new Date(expiresAt) : null;

			if (!permissions?.canCreateFolderLinks) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbFolder = db
				.select({ id: folders.id })
				.from(folders)
				.where(and(eq(folders.user_id, userId!), eq(folders.uuid, uuid)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const identifierLength = await getSetting('folderIdentifierLength');

			const identifier =
				process.platform === 'win32'
					? generateIdentifier({ length: identifierLength, customAlphabet: lowercaseUrlAlphabet })
					: generateIdentifier({ length: identifierLength });

			const shareInsert: typeof folderShare.$inferInsert = {
				folder_id: dbFolder.id,
				uuid: ulid(),
				identifier,
				expires_at: expiresAtDate,
				allow_zip_download: allowZipDownload ?? false,
			};

			const result = db
				.insert(folderShare)
				.values(shareInsert)
				.onConflictDoNothing()
				.returning({
					uuid: folderShare.uuid,
					identifier: folderShare.identifier,
					allowZipDownload: folderShare.allow_zip_download,
					expiresAt: folderShare.expires_at,
					createdAt: folderShare.created_at,
					updatedAt: folderShare.updated_at,
				})
				.get();

			if (!result) return reply.status(500).send({ message: 'Failed to create share' });

			return reply.send(result);
		},
	);

	app.get(
		'/api/v1/folders/:uuid/share',
		{
			schema: {
				params: folderGetShareParamsSchema,
				response: {
					200: folderGetShareResponseSchema,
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

			const result = db
				.select({
					uuid: folderShare.uuid,
					identifier: folderShare.identifier,
					allowZipDownload: folderShare.allow_zip_download,
					expiresAt: folderShare.expires_at,
					createdAt: folderShare.created_at,
					updatedAt: folderShare.updated_at,
				})
				.from(folderShare)
				.where(eq(folderShare.folder_id, dbFolder.id))
				.orderBy(desc(folderShare.created_at))
				.all();

			return reply.send(result);
		},
	);

	app.patch(
		'/api/v1/folders/:uuid/share/:shareUuid',
		{
			schema: {
				params: folderPatchShareParamsSchema,
				body: folderPatchShareBodySchema,
				response: {
					200: folderPatchShareResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid, shareUuid } = request.params;
			const { expiresAt, allowZipDownload } = request.body;
			const { userId, permissions } = request;
			if (!permissions?.canCreateFolderLinks) return reply.status(401).send({ message: 'Unauthorized' });
			const expiresAtDate = expiresAt ? new Date(expiresAt) : null;

			const dbFolder = db
				.select({ id: folders.id })
				.from(folders)
				.where(and(eq(folders.user_id, userId!), eq(folders.uuid, uuid)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const dbShare = db
				.select({ id: folderShare.id })
				.from(folderShare)
				.where(and(eq(folderShare.folder_id, dbFolder.id), eq(folderShare.uuid, shareUuid)))
				.get();

			if (!dbShare) {
				return reply.status(404).send({ message: 'Share not found' });
			}

			const shareUpdate: Partial<typeof folderShare.$inferInsert> = {
				...(expiresAt === undefined ? {} : { expires_at: expiresAtDate }),
				...(allowZipDownload === undefined ? {} : { allow_zip_download: allowZipDownload }),
			};

			const result = db
				.update(folderShare)
				.set(shareUpdate)
				.where(eq(folderShare.id, dbShare.id))
				.returning({
					uuid: folderShare.uuid,
					identifier: folderShare.identifier,
					allowZipDownload: folderShare.allow_zip_download,
					expiresAt: folderShare.expires_at,
					createdAt: folderShare.created_at,
					updatedAt: folderShare.updated_at,
				})
				.get();

			if (!result) return reply.status(404).send({ message: 'Share not found' });

			return reply.send(result);
		},
	);

	app.delete(
		'/api/v1/folders/:uuid/share/:shareUuid',
		{
			schema: {
				params: folderDeleteShareParamsSchema,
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
			const { uuid, shareUuid } = request.params;
			const { userId } = request;

			const dbFolder = db
				.select({ id: folders.id })
				.from(folders)
				.where(and(eq(folders.user_id, userId!), eq(folders.uuid, uuid)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const dbShare = db
				.select({ id: folderShare.id })
				.from(folderShare)
				.where(and(eq(folderShare.folder_id, dbFolder.id), eq(folderShare.uuid, shareUuid)))
				.get();

			if (!dbShare) {
				return reply.status(404).send({ message: 'Share not found' });
			}

			db.delete(folderShare).where(eq(folderShare.id, dbShare.id)).run();

			return reply.status(204).send();
		},
	);
};

export default route;
