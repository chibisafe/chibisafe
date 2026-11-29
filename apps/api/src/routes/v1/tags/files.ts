import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { tags } from '@/db/schema/tags.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { filesGetResponseSchema } from '@/schemas/files.ts';
import { paginationQuerySchema } from '@/schemas/query.ts';
import { tagGetFilesParamsSchema } from '@/schemas/tags.ts';
import {
	createResponseCacheKey,
	getFilesRevisionKey,
	getRevisionToken,
	getTagRevisionKey,
	getTagsRevisionKey,
	getViewerScope,
	sendCachedJsonResponse,
} from '@/util/cache.ts';
import { loadTaggedFiles } from '@/util/taggedFiles.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.get(
		'/api/v1/tags/:uuid/files',
		{
			schema: {
				params: tagGetFilesParamsSchema,
				querystring: paginationQuerySchema,
				response: {
					200: filesGetResponseSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Tags'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { limit = 50, offset = 0 } = request.query;
			const { userId, permissions } = request;
			const dbTag = db
				.select({
					id: tags.id,
				})
				.from(tags)
				.where(and(eq(tags.user_id, userId!), eq(tags.uuid, uuid)))
				.get();
			if (!dbTag) return reply.status(404).send({ message: 'Tag not found' });

			const cacheKey = createResponseCacheKey({
				scope: getViewerScope(userId),
				route: '/api/v1/tags/:uuid/files',
				query: { canManageFiles: Boolean(permissions?.canManageFiles), limit, offset, uuid },
				revisions: await getRevisionToken(
					getFilesRevisionKey(userId),
					getTagsRevisionKey(userId),
					getTagRevisionKey(userId, uuid),
				),
			});

			return sendCachedJsonResponse({
				audience: 'private',
				reply,
				request,
				cacheKey,
				logger: request.log,
				load: async () =>
					loadTaggedFiles({
						tagIds: [dbTag.id],
						userId: userId!,
						canManageFiles: Boolean(permissions?.canManageFiles),
						limit,
						offset,
					}),
			});
		},
	);
};

export default route;
