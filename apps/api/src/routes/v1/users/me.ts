import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { userGetMeResponseSchema } from '@/schemas/users.ts';
import { getUserAuthorization } from '@/util/authz.ts';
import {
	createResponseCacheKey,
	getCachedValue,
	getRevisionToken,
	getViewerRevisionKey,
	getViewerScope,
	sendJsonResponse,
} from '@/util/cache.ts';
import { EMPTY_PERMISSIONS } from '@/util/responseMappers.ts';
import { getUserFileStats } from '@/util/userFileStats.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.get(
		'/api/v1/users/me',
		{
			schema: {
				response: {
					200: userGetMeResponseSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Users'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { userId } = request;
			const cacheKey = createResponseCacheKey({
				scope: getViewerScope(userId),
				route: '/api/v1/users/me',
				query: {
					impersonating: Boolean(request.impersonatedBy),
					authMethod: request.authMethod,
					permissions: request.permissions ?? EMPTY_PERMISSIONS,
				},
				revisions: await getRevisionToken(getViewerRevisionKey(userId)),
			});

			const payload = await getCachedValue({
				cacheKey,
				logger: request.log,
				load: () => {
					const fileStats = getUserFileStats(userId!);
					const authorization = getUserAuthorization(userId!);

					const dbUser = db
						.select({
							uuid: users.uuid,
							username: users.username,
							banned: users.banned,
							updatedAt: users.updated_at,
						})
						.from(users)
						.where(eq(users.id, userId!))
						.get();

					if (!dbUser) {
						return null;
					}

					return {
						uuid: dbUser.uuid,
						username: dbUser.username,
						banned: Boolean(dbUser.banned),
						updatedAt: dbUser.updatedAt,
						apiKey: null,
						impersonating: Boolean(request.impersonatedBy),
						...authorization,
						permissions: request.permissions ?? EMPTY_PERMISSIONS,
						...fileStats,
					};
				},
			});

			if (!payload) {
				return reply.status(500).send({ message: 'Internal Server Error' });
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
};

export default route;
