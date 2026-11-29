import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { filesToTags, tags, tagsToTags } from '@/db/schema/tags.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { tagBulkDeleteBodySchema } from '@/schemas/tags.ts';
import { bumpRevision, getFilesRevisionKey, getTagRevisionKey, getTagsRevisionKey } from '@/util/cache.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/tags/bulk-delete',
		{
			schema: {
				body: tagBulkDeleteBodySchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Tags'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuids } = request.body;
			const { userId, permissions } = request;

			const deleted = db.transaction((tx) => {
				const tagsToDeleteFromDb = tx
					.delete(tags)
					.where(and(permissions?.canManageTags ? undefined : eq(tags.user_id, userId!), inArray(tags.uuid, uuids)))
					.returning({ id: tags.id, uuid: tags.uuid })
					.all();

				const tagIds = tagsToDeleteFromDb.map((tags) => tags.id);
				tx.delete(tagsToTags).where(inArray(tagsToTags.child_tag_id, tagIds)).run();
				tx.delete(filesToTags).where(inArray(filesToTags.tag_id, tagIds)).run();
				return tagsToDeleteFromDb;
			});

			if (deleted.length)
				await bumpRevision(
					getTagsRevisionKey(userId),
					...deleted.map(({ uuid }) => getTagRevisionKey(userId, uuid)),
					getFilesRevisionKey(userId),
				);

			return reply.status(204).send();
		},
	);
};

export default route;
