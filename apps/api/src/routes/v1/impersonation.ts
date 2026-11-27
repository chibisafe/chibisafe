import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { ipBanMiddleware } from '@/middlewares/ipBan.ts';
import { loginResponseSchema } from '@/schemas/auth.ts';
import { badRequestSchema, forbiddenSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { strictObject, z } from '@/schemas/zod.ts';
import {
	createImpersonationSession,
	deleteImpersonationSessionByToken,
	getSessionByToken,
} from '@/services/session.ts';
import { AUDIT_ACTIONS, recordAuditLog } from '@/util/auditLogs.ts';
import { canImpersonate, getUserAuthorization } from '@/util/authz.ts';
import { ADMIN_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS } from '@/util/cookie.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(ipBanMiddleware);
	await app.register(authMiddleware, { passThrough: true });

	app.get(
		'/api/v1/auth/impersonation',
		{
			schema: { tags: ['Auth'], response: { 200: strictObject({ canReturn: z.boolean() }) } },
		},
		async (request, reply) => {
			const token = request.cookies[ADMIN_SESSION_COOKIE_NAME];
			const original = token ? getSessionByToken(token) : null;
			return reply
				.header('Cache-Control', 'no-store')
				.send({ canReturn: Boolean(original && !original.impersonated_by) });
		},
	);

	app.post(
		'/api/v1/auth/impersonate',
		{
			schema: {
				tags: ['Auth'],
				body: strictObject({ userUuid: z.string().min(1) }),
				response: {
					200: loginResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					404: notFoundSchema,
				},
			},
		},
		async (request, reply) => {
			if (
				request.authMethod !== 'session' ||
				!request.userId ||
				!request.sessionToken ||
				!request.sessionId ||
				!request.permissions?.canManageUsers
			)
				return reply.status(401).send({ message: 'A user-management session is required.' });
			if (request.impersonatedBy)
				return reply.status(400).send({ message: 'Return to your account before switching to another user.' });
			const target = db.select().from(users).where(eq(users.uuid, request.body.userUuid)).get();
			if (!target) return reply.status(404).send({ message: 'User not found.' });
			if (target.id === request.userId || target.banned)
				return reply.status(400).send({ message: 'Choose another active user.' });

			if (!canImpersonate(request.userId, target.id))
				return reply.status(403).send({ message: 'You cannot impersonate a user with permissions you do not have.' });

			const session = createImpersonationSession(
				request.userId,
				target.id,
				request.sessionId,
				request.ip,
				request.headers['user-agent'] ?? null,
			);
			recordAuditLog({
				action: AUDIT_ACTIONS.IMPERSONATION_STARTED,
				actorAuthMethod: 'session',
				actorUserId: request.userId,
				targetType: 'user',
				targetUuid: target.uuid,
				requestIp: request.ip,
				userAgent: request.headers['user-agent'] ?? null,
			});
			reply.setCookie(ADMIN_SESSION_COOKIE_NAME, request.sessionToken, SESSION_COOKIE_OPTIONS);
			reply.setCookie(SESSION_COOKIE_NAME, session.token, SESSION_COOKIE_OPTIONS);
			return reply.header('Cache-Control', 'no-store').send({
				user: {
					uuid: target.uuid,
					username: target.username,
					banned: Boolean(target.banned),
					...getUserAuthorization(target.id),
				},
			});
		},
	);

	app.post(
		'/api/v1/auth/stop-impersonation',
		{
			schema: { tags: ['Auth'], response: { 204: z.any(), 400: badRequestSchema, 401: unauthorizedSchema } },
		},
		async (request, reply) => {
			const token = request.cookies[ADMIN_SESSION_COOKIE_NAME];
			if (!token || request.authMethod === 'api_key' || (request.userId && !request.impersonatedBy))
				return reply.status(400).send({ message: 'There is no impersonation session to return from.' });
			const original = getSessionByToken(token);
			if (!original || original.impersonated_by) {
				if (request.sessionToken && request.impersonatedBy)
					deleteImpersonationSessionByToken(request.sessionToken, request.impersonatedBy);
				reply.clearCookie(ADMIN_SESSION_COOKIE_NAME, { path: '/' });
				reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
				return reply.status(401).send({ message: 'Your original session expired. Sign in again.' });
			}
			if (request.impersonatedBy && request.impersonatedBy !== original.user_id)
				return reply.status(400).send({ message: 'The original session does not match this account switch.' });
			const currentToken = request.sessionToken ?? request.cookies[SESSION_COOKIE_NAME];
			if (currentToken) deleteImpersonationSessionByToken(currentToken, original.user_id);
			recordAuditLog({
				action: AUDIT_ACTIONS.IMPERSONATION_STOPPED,
				actorAuthMethod: 'session',
				actorUserId: original.user_id,
				metadata: { impersonatedUserId: request.userId ?? null },
				requestIp: request.ip,
				userAgent: request.headers['user-agent'] ?? null,
			});
			reply.setCookie(SESSION_COOKIE_NAME, token, SESSION_COOKIE_OPTIONS);
			reply.clearCookie(ADMIN_SESSION_COOKIE_NAME, { path: '/' });
			return reply.status(204).send();
		},
	);
};
export default route;
