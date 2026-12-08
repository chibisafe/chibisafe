import type { FastifyPluginAsyncZodOpenApi } from 'fastify-zod-openapi';

import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, forbiddenSchema, internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { instanceStatisticsGetResponseSchema, statisticsGetQuerySchema } from '@/schemas/statistics.ts';
import { createResponseCacheKey, sendCachedJsonResponse } from '@/util/cache.ts';
import { getInstanceStatistics } from '@/util/libraryStatistics.ts';

const path = '/api/v1/admin/statistics';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.get(
		path,
		{
			schema: {
				summary: 'Get statistics for the entire instance',
				description: 'Requires Manage files permission and includes anonymous and quarantined uploads.',
				tags: ['Statistics'],
				querystring: statisticsGetQuerySchema,
				response: {
					200: instanceStatisticsGetResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					500: internalServerErrorSchema,
				},
			},
		},
		async (request, reply) => {
			if (!request.permissions?.canManageFiles)
				return reply.status(403).send({ message: 'Manage all files permission is required.' });

			const { topLimit } = request.query;
			const cacheKey = createResponseCacheKey({
				scope: 'instance',
				route: path,
				query: { topLimit },
				// The cache key includes SQLite's database change token, including writes by other viewers.
				revisions: [],
			});
			return sendCachedJsonResponse({
				audience: 'private',
				cacheKey,
				request,
				reply,
				logger: request.log,
				load: () => getInstanceStatistics({ topLimit }),
			});
		},
	);
};

export default route;
