import { setTimeout as delay } from 'node:timers/promises';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { rolesToUsers } from '@/db/schema/roles.ts';
import { users } from '@/db/schema/users.ts';
import { ipBanMiddleware } from '@/middlewares/ipBan.ts';
import { loginBodySchema, loginFailureSchema, loginResponseSchema, registerBodySchema } from '@/schemas/auth.ts';
import {
	badRequestSchema,
	conflictSchema,
	forbiddenSchema,
	internalServerErrorSchema,
	tooManyRequestsSchema,
	unauthorizedSchema,
} from '@/schemas/error.ts';
import { z } from '@/schemas/zod.ts';
import { claimInviteForUser, getValidInvite } from '@/services/invite.ts';
import { hashPassword, verifyPassword } from '@/services/password.ts';
import { ensureDefaultAppRole } from '@/services/role.ts';
import { createSession, logoutSession } from '@/services/session.ts';
import { consumeSecondFactor, getTwoFactor, getTwoFactorKey } from '@/services/twoFactor.ts';
import { PermissionGrantError } from '@/util/adminAccess.ts';
import { AUDIT_ACTIONS, recordAuditLog } from '@/util/auditLogs.ts';
import { clearAuthFailures, getAuthThrottleRemainingMs, recordAuthFailure } from '@/util/authThrottle.ts';
import { getUserAuthorization } from '@/util/authz.ts';
import { applyPrivateNoStoreHeaders } from '@/util/cache.ts';
import { ADMIN_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS } from '@/util/cookie.ts';
import { getSetting } from '@/util/settings.ts';
import { createTaskLimiter } from '@/util/taskLimiter.ts';

// Bound concurrent expensive verifications during distributed password guessing.
const acquireThrottledVerification = createTaskLimiter({ concurrency: 4, maxQueued: 8 });

const getSessionResponse = (user: { uuid: string; username: string; banned: boolean | null; id: number }) => {
	const authorization = getUserAuthorization(user.id);

	return {
		user: {
			uuid: user.uuid,
			username: user.username,
			banned: Boolean(user.banned),
			...authorization,
		},
	};
};

class InviteUnavailableError extends Error {}

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(ipBanMiddleware);

	app.post(
		'/api/v1/auth/login',
		{
			schema: {
				body: loginBodySchema,
				response: {
					200: loginResponseSchema,
					429: tooManyRequestsSchema,
					401: loginFailureSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Auth'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			applyPrivateNoStoreHeaders(reply);
			const { username, password, code } = request.body;
			const throttleKey = `password-ip:${request.ip ?? 'unknown'}`;
			const accountThrottleKey = `password-account:${username.toLowerCase()}`;

			const accountThrottled = getAuthThrottleRemainingMs(accountThrottleKey) > 0;
			if (getAuthThrottleRemainingMs(throttleKey) > 0) {
				return reply.status(429).send({ message: 'Too many login attempts' });
			}

			using slot = accountThrottled ? await acquireThrottledVerification().catch(() => null) : null;
			if (accountThrottled) {
				if (!slot) return await reply.status(429).send({ message: 'Too many login attempts' });
				await delay(1_000);
			}
			const dbUser = db
				.select({
					id: users.id,
					uuid: users.uuid,
					username: users.username,
					password: users.password,
					banned: users.banned,
				})
				.from(users)
				.where(eq(users.username, username.toLowerCase()))
				.get();

			if (!dbUser) {
				recordAuthFailure(throttleKey);
				recordAuthFailure(accountThrottleKey);
				if (accountThrottled) return await reply.status(429).send({ message: 'Too many login attempts' });
				return await reply.status(401).send({ message: 'Wrong username/password.' });
			}

			const isValidPassword = await verifyPassword(password, dbUser.password);
			if (!isValidPassword) {
				recordAuthFailure(throttleKey);
				recordAuthFailure(accountThrottleKey);
				if (accountThrottled) return await reply.status(429).send({ message: 'Too many login attempts' });
				return await reply.status(401).send({ message: 'Wrong username/password.' });
			}

			const factorKey = code ? await getTwoFactorKey() : null;
			if (getAuthThrottleRemainingMs(throttleKey) > 0) {
				return await reply.status(429).send({ message: 'Too many login attempts' });
			}
			const factorThrottleKey = `password-factor:${dbUser.id}`;
			const authenticated = db.transaction(
				(tx) => {
					const current = tx
						.select()
						.from(users)
						.where(and(eq(users.id, dbUser.id), eq(users.password, dbUser.password)))
						.get();
					if (!current || current.banned) return { kind: 'changed' } as const;
					const factor = getTwoFactor(current.id);
					if (factor && factor.last_used_step !== null) {
						if (!code) return { kind: 'required' } as const;
						if (getAuthThrottleRemainingMs(factorThrottleKey) > 0) return { kind: 'throttled' } as const;
						if (!consumeSecondFactor(factor, code, factorKey)) return { kind: 'invalid' } as const;
					}
					return {
						kind: 'authenticated',
						user: current,
						session: createSession(current.id, request.ip ?? null, request.headers['user-agent'] ?? null),
					} as const;
				},
				{ behavior: 'immediate' },
			);
			if (authenticated.kind === 'changed')
				return await reply.status(401).send({ message: 'Your credentials or account access changed. Sign in again.' });
			if (authenticated.kind === 'required')
				return await reply.status(401).send({
					message: 'Enter an authenticator or recovery code.',
					code: 'TWO_FACTOR_REQUIRED',
				});
			if (authenticated.kind === 'throttled')
				return await reply.status(429).send({ message: 'Too many login attempts' });
			if (authenticated.kind === 'invalid') {
				recordAuthFailure(throttleKey);
				recordAuthFailure(factorThrottleKey);
				return await reply.status(401).send({
					message: 'The authenticator or recovery code is invalid or has already been used.',
					code: 'TWO_FACTOR_INVALID',
				});
			}
			clearAuthFailures(factorThrottleKey);
			clearAuthFailures(throttleKey);
			clearAuthFailures(accountThrottleKey);
			const { session } = authenticated;

			reply.clearCookie(ADMIN_SESSION_COOKIE_NAME, { path: '/' });
			reply.setCookie(SESSION_COOKIE_NAME, session.token, SESSION_COOKIE_OPTIONS);

			return await reply.send(getSessionResponse(authenticated.user));
		},
	);

	app.post(
		'/api/v1/auth/register',
		{
			schema: {
				body: registerBodySchema,
				response: {
					200: loginResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					409: conflictSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Auth'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { username, password, inviteCode } = request.body;
			const registrationEnabled = await getSetting('registrationEnabled');

			const code = inviteCode?.trim();
			const invite = code ? getValidInvite(code) : null;
			if (code && !invite) {
				return reply.status(403).send({ message: 'This invitation is invalid, expired, or no longer available.' });
			}
			if (!registrationEnabled && !invite) {
				return reply.status(403).send({ message: 'An invitation is required to create an account.' });
			}

			const existingUser = db
				.select({ id: users.id })
				.from(users)
				.where(eq(users.username, username.toLowerCase()))
				.get();

			if (existingUser) {
				return reply.status(400).send({ message: 'Username already taken.' });
			}

			const hashedPassword = await hashPassword(password);
			const role = await ensureDefaultAppRole();
			let newUser;
			try {
				newUser = db.transaction((tx) => {
					const user = tx
						.insert(users)
						.values({
							uuid: ulid(),
							username: username.toLowerCase(),
							password: hashedPassword,
							created_at: new Date(),
						})
						.returning({ id: users.id, uuid: users.uuid, username: users.username, banned: users.banned })
						.get()!;
					tx.insert(rolesToUsers).values({ user_id: user.id, role_id: role.id }).run();
					if (invite && !claimInviteForUser(invite.id, user.id, role.id)) throw new InviteUnavailableError();
					recordAuditLog({
						action: AUDIT_ACTIONS.USER_SIGNED_UP,
						actorAuthMethod: 'session',
						actorUserId: user.id,
						metadata: { method: invite ? 'invite' : 'public', inviteUuid: invite?.uuid ?? null },
						targetType: 'user',
						targetUuid: user.uuid,
						userAgent: request.headers['user-agent'] ?? null,
					});
					return user;
				});
			} catch (error) {
				if (error instanceof InviteUnavailableError || error instanceof PermissionGrantError) {
					return reply.status(409).send({ message: 'Invite is no longer available.' });
				}
				if (db.select({ id: users.id }).from(users).where(eq(users.username, username.toLowerCase())).get()) {
					return reply.status(409).send({ message: 'Username already taken.' });
				}
				request.log.error(error, 'Registration failed');
				return reply.status(500).send({ message: 'Failed to create user.' });
			}

			const session = createSession(newUser.id, request.ip ?? null, request.headers['user-agent'] ?? null);

			reply.clearCookie(ADMIN_SESSION_COOKIE_NAME, { path: '/' });
			reply.setCookie(SESSION_COOKIE_NAME, session.token, SESSION_COOKIE_OPTIONS);

			return reply.send(getSessionResponse(newUser));
		},
	);

	app.post(
		'/api/v1/auth/logout',
		{
			schema: {
				response: {
					204: z.any(),
					500: internalServerErrorSchema,
				},
				tags: ['Auth'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const token = request.cookies[SESSION_COOKIE_NAME];

			if (token) {
				logoutSession(token);
			}

			reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
			reply.clearCookie(ADMIN_SESSION_COOKIE_NAME, { path: '/' });

			return reply.status(204).send();
		},
	);
};

export default route;
