import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { filesToTags, tags, tagsToTags } from '@/db/schema/tags.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import {
	tagDeleteParamsSchema,
	tagGetParamsSchema,
	tagGetResponseSchema,
	tagPatchBodySchema,
	tagPatchParamsSchema,
	tagPatchResponseSchema,
} from '@/schemas/tags.ts';
import {
	bumpRevision,
	createResponseCacheKey,
	getCachedValue,
	getFilesRevisionKey,
	getRevisionToken,
	getTagRevisionKey,
	getTagsRevisionKey,
	getViewerScope,
	sendJsonResponse,
} from '@/util/cache.ts';
import { getTagChildren, getTagDescendantIds, getTagParents } from '@/util/tagRelations.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.get(
		'/api/v1/tags/:uuid',
		{
			schema: {
				params: tagGetParamsSchema,
				response: {
					200: tagGetResponseSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Tags'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { userId } = request;
			const cacheKey = createResponseCacheKey({
				scope: getViewerScope(userId),
				route: '/api/v1/tags/:uuid',
				query: { uuid },
				revisions: await getRevisionToken(getTagsRevisionKey(userId), getTagRevisionKey(userId, uuid)),
			});

			const payload = await getCachedValue({
				cacheKey,
				logger: request.log,
				load: () => {
					const tag = db
						.select({
							uuid: tags.uuid,
							name: tags.name,
							createdAt: tags.created_at,
							updatedAt: tags.updated_at,
						})
						.from(tags)
						.where(and(eq(tags.user_id, userId!), eq(tags.uuid, uuid)))
						.get();
					if (!tag) return null;
					return {
						...tag,
						parents: getTagParents(userId!, [uuid]).get(uuid) ?? [],
						children: getTagChildren(userId!, uuid),
					};
				},
			});

			if (!payload) {
				return reply.status(404).send({ message: 'Tag not found' });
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
		'/api/v1/tags/:uuid',
		{
			schema: {
				params: tagPatchParamsSchema,
				body: tagPatchBodySchema,
				response: {
					200: tagPatchResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Tags'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { userId } = request;
			const { uuid } = request.params;
			const { name, parents } = request.body;

			const dbTag = db
				.select({ id: tags.id })
				.from(tags)
				.where(and(eq(tags.user_id, userId!), eq(tags.uuid, uuid)))
				.get();

			if (!dbTag) {
				return reply.status(404).send({ message: 'Tag not found' });
			}
			let parentTags: { id: number; uuid: string }[] | undefined;
			if (parents !== undefined) {
				const uniqueParents = [...new Set(parents)];
				if (uniqueParents.includes(uuid)) {
					return reply.status(400).send({ message: 'A tag cannot be its own parent' });
				}
				parentTags = uniqueParents.length
					? db
							.select({ id: tags.id, uuid: tags.uuid })
							.from(tags)
							.where(and(eq(tags.user_id, userId!), inArray(tags.uuid, uniqueParents)))
							.all()
					: [];
				if (parentTags.length !== uniqueParents.length) {
					return reply.status(400).send({ message: 'Invalid parent tags' });
				}
				const currentParentIds = new Set(
					db
						.select({ id: tagsToTags.parent_tag_id })
						.from(tagsToTags)
						.where(eq(tagsToTags.child_tag_id, dbTag.id))
						.all()
						.map((parent) => parent.id),
				);
				const descendants = getTagDescendantIds(userId!, dbTag.id);
				if (parentTags.some((parent) => !currentParentIds.has(parent.id) && descendants.has(parent.id))) {
					return reply.status(400).send({ message: 'A parent tag cannot be a descendant of this tag' });
				}
			}

			const returningTag = db.transaction((tx) => {
				if (parentTags !== undefined) {
					tx.delete(tagsToTags).where(eq(tagsToTags.child_tag_id, dbTag.id)).run();
					if (parentTags.length) {
						tx.insert(tagsToTags)
							.values(parentTags.map((parent) => ({ parent_tag_id: parent.id, child_tag_id: dbTag.id })))
							.run();
					}
				}
				return tx
					.update(tags)
					.set(name === undefined ? { updated_at: new Date() } : { name })
					.where(and(eq(tags.user_id, userId!), eq(tags.id, dbTag.id)))
					.returning({
						uuid: tags.uuid,
						name: tags.name,
						createdAt: tags.created_at,
						updatedAt: tags.updated_at,
					})
					.get();
			});

			if (returningTag) {
				await bumpRevision(getTagsRevisionKey(userId), getTagRevisionKey(userId, uuid), getFilesRevisionKey(userId));
				return reply.send(returningTag);
			}

			return reply.status(500).send({ message: 'Internal Server Error' });
		},
	);

	app.delete(
		'/api/v1/tags/:uuid',
		{
			schema: {
				params: tagDeleteParamsSchema,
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
			const { uuid } = request.params;
			const { userId } = request;

			const dbTag = db
				.select({ id: tags.id })
				.from(tags)
				.where(and(eq(tags.user_id, userId!), eq(tags.uuid, uuid)))
				.get();

			if (!dbTag) {
				return reply.status(404).send({ message: 'Tag not found' });
			}

			db.transaction((tx) => {
				tx.delete(tags).where(eq(tags.id, dbTag.id)).run();
				tx.delete(tagsToTags).where(eq(tagsToTags.child_tag_id, dbTag.id)).run();
				tx.delete(filesToTags).where(eq(filesToTags.tag_id, dbTag.id)).run();
			});
			await bumpRevision(getTagsRevisionKey(userId), getTagRevisionKey(userId, uuid), getFilesRevisionKey(userId));

			return reply.status(204).send();
		},
	);
};

export default route;
