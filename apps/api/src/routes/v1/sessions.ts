import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { sessionParamsSchema, sessionsResponseSchema } from '@/schemas/sessions.ts';
import { deleteUserSession, listUserSessions } from '@/services/session.ts';
import { applyPrivateNoStoreHeaders } from '@/util/cache.ts';
import { ADMIN_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.addHook('onRequest', async (_request, reply) => {
		applyPrivateNoStoreHeaders(reply);
	});

	app.get(
		'/api/v1/auth/sessions',
		{
			schema: {
				response: {
					200: sessionsResponseSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Auth'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			if (request.authMethod !== 'session' || request.impersonatedBy)
				return reply.status(401).send({ message: 'Unauthorized' });

			return reply.send(
				listUserSessions(request.userId!).map((session) => ({
					id: session.id,
					ipAddress: session.ip_address,
					userAgent: session.user_agent,
					impersonated: session.impersonated_by !== null,
					createdAt: session.created_at,
					expiresAt: session.expires_at,
					current: session.id === request.sessionId,
				})),
			);
		},
	);

	app.delete(
		'/api/v1/auth/sessions/:id',
		{
			schema: {
				params: sessionParamsSchema,
				response: {
					204: { description: 'Session revoked' },
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Auth'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			if (request.authMethod !== 'session' || request.impersonatedBy)
				return reply.status(401).send({ message: 'Unauthorized' });
			if (!deleteUserSession(request.params.id, request.userId!)) {
				return reply.status(404).send({ message: 'Session not found' });
			}

			if (request.sessionId === request.params.id) {
				reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
				reply.clearCookie(ADMIN_SESSION_COOKIE_NAME, { path: '/' });
			}
			return reply.status(204).send();
		},
	);
};

export default route;
