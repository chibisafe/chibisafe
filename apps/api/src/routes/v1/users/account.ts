import { and, eq, ne, or } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { sessions, users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import {
	badRequestSchema,
	conflictSchema,
	forbiddenSchema,
	tooManyRequestsSchema,
	unauthorizedSchema,
} from '@/schemas/error.ts';
import { userPatchMeBodySchema, userPatchMeResponseSchema } from '@/schemas/users.ts';
import { hashPassword, verifyPassword } from '@/services/password.ts';
import { getSessionByToken, rotateSessionToken } from '@/services/session.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { clearAuthFailures, getAuthThrottleRemainingMs, recordAuthFailure } from '@/util/authThrottle.ts';
import { getUserAuthorization } from '@/util/authz.ts';
import { bumpViewerResources } from '@/util/cache.ts';
import { SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS } from '@/util/cookie.ts';
import { getUserFileStats } from '@/util/userFileStats.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.patch(
		'/api/v1/users/me',
		{
			schema: {
				tags: ['Users'],
				body: userPatchMeBodySchema,
				response: {
					200: userPatchMeResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					409: conflictSchema,
					429: tooManyRequestsSchema,
				},
			},
		},
		async (request, reply) => {
			const { userId, sessionId, sessionToken } = request;
			if (request.authMethod !== 'session' || !userId || !sessionId || !sessionToken)
				return reply.status(401).send({ message: 'Sign in to change your account.' });
			if (request.impersonatedBy)
				return reply.status(403).send({ message: 'Return to your own account before changing account details.' });
			const current = db.select().from(users).where(eq(users.id, userId)).get();
			if (!current) return reply.status(401).send({ message: 'Sign in again.' });
			const { username, newPassword, oldPassword } = request.body;
			const throttleKey = `account-password:${userId}`;
			let password: string | undefined;
			if (newPassword !== undefined && oldPassword !== undefined) {
				if (getAuthThrottleRemainingMs(throttleKey) > 0)
					return reply.status(429).send({ message: 'Too many password attempts. Try again in 15 minutes.' });
				if (!(await verifyPassword(oldPassword, current.password))) {
					recordAuthFailure(throttleKey);
					return reply.status(400).send({ message: 'Current password is incorrect.' });
				}
				password = await hashPassword(newPassword);
			}
			if (!getSessionByToken(sessionToken))
				return reply.status(401).send({ message: 'Your session ended. Sign in again.' });
			if (
				username &&
				db
					.select({ id: users.id })
					.from(users)
					.where(and(eq(users.username, username), ne(users.id, userId)))
					.get()
			)
				return reply.status(409).send({ message: 'That username is already taken.' });
			const result = db.transaction((tx) => {
				const updated = tx
					.update(users)
					.set({
						...(username === undefined ? {} : { username }),
						...(password === undefined ? {} : { password }),
						updated_at: new Date(),
					})
					.where(and(eq(users.id, userId), eq(users.password, current.password), eq(users.username, current.username)))
					.returning()
					.get();
				if (!updated) return null;
				let token: string | undefined;
				if (password !== undefined) {
					tx.delete(sessions)
						.where(
							or(and(eq(sessions.user_id, userId), ne(sessions.id, sessionId)), eq(sessions.impersonated_by, userId)),
						)
						.run();
					token = rotateSessionToken(sessionId).token;
					recordAuditLogFromRequest(request, {
						action: AUDIT_ACTIONS.USER_PASSWORD_CHANGED,
						targetType: 'user',
						targetUuid: current.uuid,
					});
				}
				if (username !== undefined && username !== current.username)
					recordAuditLogFromRequest(request, {
						action: AUDIT_ACTIONS.USER_PROFILE_UPDATED,
						targetType: 'user',
						targetUuid: current.uuid,
						metadata: { previousUsername: current.username, username },
					});
				return { updated, token };
			});
			if (!result)
				return reply.status(409).send({ message: 'Your account changed during this request. Reload and try again.' });
			if (result.token) {
				clearAuthFailures(throttleKey);
				reply.setCookie(SESSION_COOKIE_NAME, result.token, SESSION_COOKIE_OPTIONS);
			}
			await bumpViewerResources(userId);
			return reply.header('Cache-Control', 'no-store').send({
				uuid: result.updated.uuid,
				username: result.updated.username,
				banned: Boolean(result.updated.banned),
				updatedAt: result.updated.updated_at,
				apiKey: null,
				...getUserAuthorization(userId),
				...getUserFileStats(userId),
			});
		},
	);
};
export default route;
