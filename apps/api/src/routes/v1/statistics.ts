import type { FastifyPluginAsyncZodOpenApi } from 'fastify-zod-openapi';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, forbiddenSchema, internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { statisticsGetQuerySchema, statisticsGetResponseSchema } from '@/schemas/statistics.ts';
import {
	createResponseCacheKey,
	getFilesRevisionKey,
	getFoldersRevisionKey,
	getRevisionToken,
	getTagsRevisionKey,
	getViewerScope,
	sendCachedJsonResponse,
} from '@/util/cache.ts';
import { getLibraryStatistics } from '@/util/libraryStatistics.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.get(
		'/api/v1/statistics',
		{
			schema: {
				summary: 'Get statistics for your personal library',
				tags: ['Statistics'],
				querystring: statisticsGetQuerySchema,
				response: {
					200: statisticsGetResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					500: internalServerErrorSchema,
				},
			},
		},
		async (request, reply) => {
			if (!request.userId) return reply.status(401).send({ message: 'Unauthorized' });
			const { userId } = request;
			const { topLimit } = request.query;
			const cacheKey = createResponseCacheKey({
				scope: getViewerScope(userId),
				route: '/api/v1/statistics',
				query: { topLimit },
				revisions: await getRevisionToken(
					getFilesRevisionKey(userId),
					getFoldersRevisionKey(userId),
					getTagsRevisionKey(userId),
				),
			});
			return sendCachedJsonResponse({
				audience: 'private',
				cacheKey,
				request,
				reply,
				logger: request.log,
				load: () => getLibraryStatistics({ userId, topLimit }),
			});
		},
	);
};

export default route;
