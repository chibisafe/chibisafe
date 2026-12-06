import { and, eq, ne } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZodOpenApi } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { twoFactor } from '@/db/schema/twoFactor.ts';
import { sessions, users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { ipBanMiddleware } from '@/middlewares/ipBan.ts';
import { badRequestSchema, conflictSchema, forbiddenSchema, tooManyRequestsSchema } from '@/schemas/error.ts';
import {
	twoFactorConfirmBodySchema,
	twoFactorDisableBodySchema,
	twoFactorRecoverySchema,
	twoFactorSetupSchema,
	twoFactorStatusSchema,
} from '@/schemas/twoFactor.ts';
import { noContentResponse } from '@/schemas/zod.ts';
import { verifyPassword } from '@/services/password.ts';
import { getSessionByToken, rotateSessionToken } from '@/services/session.ts';
import {
	consumeSecondFactor,
	createRecoveryCodes,
	createTwoFactorSetup,
	getTwoFactor,
	getTwoFactorKey,
	matchAuthenticatorStep,
} from '@/services/twoFactor.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { clearAuthFailures, getAuthThrottleRemainingMs, recordAuthFailure } from '@/util/authThrottle.ts';
import { applyPrivateNoStoreHeaders } from '@/util/cache.ts';
import { SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS } from '@/util/cookie.ts';

const SETUP_TTL_MS = 10 * 60 * 1_000;
const path = '/api/v1/auth/two-factor';
const ownSessionMessage = 'Sign in with your own account to manage two-factor authentication.';
const setupUnavailableMessage = 'Authenticator setup is unavailable. Check the server’s signing secret.';
const tooManyAttemptsMessage = 'Too many verification attempts. Try again in 15 minutes.';

function ownSession(request: FastifyRequest) {
	const { userId, sessionId, sessionToken } = request;
	if (request.authMethod !== 'session' || request.impersonatedBy || !userId || !sessionId || !sessionToken) return null;
	return { userId, sessionId, sessionToken };
}

function getAccount(userId: number) {
	return db
		.select({ uuid: users.uuid, username: users.username, password: users.password })
		.from(users)
		.where(eq(users.id, userId))
		.get();
}

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(ipBanMiddleware);
	await app.register(authMiddleware);
	app.addHook('onRequest', async (_request, reply) => {
		applyPrivateNoStoreHeaders(reply);
	});

	app.get(
		path,
		{ schema: { tags: ['Auth'], response: { 200: twoFactorStatusSchema, 403: forbiddenSchema } } },
		async (request, reply) => {
			const session = ownSession(request);
			if (!session) return reply.status(403).send({ message: ownSessionMessage });
			return reply.send({ enabled: typeof getTwoFactor(session.userId)?.last_used_step === 'number' });
		},
	);

	app.post(
		`${path}/setup`,
		{
			schema: {
				tags: ['Auth'],
				response: { 200: twoFactorSetupSchema, 403: forbiddenSchema, 409: conflictSchema },
			},
		},
		async (request, reply) => {
			const session = ownSession(request);
			if (!session) return reply.status(403).send({ message: ownSessionMessage });
			const user = getAccount(session.userId);
			if (!user) return reply.status(403).send({ message: ownSessionMessage });
			const key = await getTwoFactorKey();
			if (!key) return reply.status(409).send({ message: setupUnavailableMessage });
			const { secret, qrCode, encryptedSecret } = await createTwoFactorSetup(key, session.userId, user.username);
			const result = db.transaction(
				() => {
					if (!getSessionByToken(session.sessionToken)) return 'signed-out';
					if (typeof getTwoFactor(session.userId)?.last_used_step === 'number') return 'enabled';
					const setup = {
						encrypted_secret: encryptedSecret,
						setup_session_id: session.sessionId,
						setup_expires_at: new Date(Date.now() + SETUP_TTL_MS),
					};
					db.insert(twoFactor)
						.values({ user_id: session.userId, ...setup })
						.onConflictDoUpdate({ target: twoFactor.user_id, set: setup })
						.run();
					return 'pending';
				},
				{ behavior: 'immediate' },
			);
			if (result === 'signed-out') return reply.status(403).send({ message: ownSessionMessage });
			if (result === 'enabled')
				return reply.status(409).send({ message: 'Two-factor authentication is already enabled.' });
			return reply.send({ secret, qrCode });
		},
	);

	app.post(
		`${path}/confirm`,
		{
			schema: {
				tags: ['Auth'],
				body: twoFactorConfirmBodySchema,
				response: {
					200: twoFactorRecoverySchema,
					400: badRequestSchema,
					403: forbiddenSchema,
					409: conflictSchema,
					429: tooManyRequestsSchema,
				},
			},
		},
		async (request, reply) => {
			const session = ownSession(request);
			if (!session) return reply.status(403).send({ message: ownSessionMessage });
			const user = getAccount(session.userId);
			if (!user) return reply.status(403).send({ message: ownSessionMessage });
			const throttleKey = `two-factor-settings:${session.userId}`;
			if (getAuthThrottleRemainingMs(throttleKey) > 0)
				return reply.status(429).send({ message: tooManyAttemptsMessage });
			const key = await getTwoFactorKey();
			if (!key) return reply.status(409).send({ message: setupUnavailableMessage });
			const validPassword = await verifyPassword(request.body.password, user.password);
			if (getAuthThrottleRemainingMs(throttleKey) > 0)
				return reply.status(429).send({ message: tooManyAttemptsMessage });
			const result = db.transaction(
				() => {
					if (!getSessionByToken(session.sessionToken) || getAccount(session.userId)?.password !== user.password)
						return { kind: 'signed-out' } as const;
					const factor = getTwoFactor(session.userId);
					if (
						!factor ||
						factor.last_used_step !== null ||
						factor.setup_session_id !== session.sessionId ||
						!factor.setup_expires_at ||
						factor.setup_expires_at <= new Date()
					)
						return { kind: 'missing-setup' } as const;
					const step = validPassword ? matchAuthenticatorStep(factor, request.body.code, key) : null;
					if (step === null) return { kind: 'invalid' } as const;
					const { codes, hashes } = createRecoveryCodes();
					db.update(twoFactor)
						.set({ last_used_step: step, recovery_hashes: hashes, setup_session_id: null, setup_expires_at: null })
						.where(eq(twoFactor.user_id, session.userId))
						.run();
					db.delete(sessions)
						.where(and(eq(sessions.user_id, session.userId), ne(sessions.id, session.sessionId)))
						.run();
					const { token } = rotateSessionToken(session.sessionId);
					recordAuditLogFromRequest(request, {
						action: AUDIT_ACTIONS.USER_TWO_FACTOR_ENABLED,
						targetType: 'user',
						targetUuid: user.uuid,
					});
					return { kind: 'enabled', codes, token } as const;
				},
				{ behavior: 'immediate' },
			);
			if (result.kind === 'signed-out') return reply.status(403).send({ message: ownSessionMessage });
			if (result.kind === 'missing-setup')
				return reply.status(409).send({ message: 'Start a new authenticator setup.' });
			if (result.kind === 'invalid') {
				recordAuthFailure(throttleKey);
				return reply
					.status(400)
					.send({ message: 'Enter your current password and the six-digit code from your authenticator.' });
			}
			clearAuthFailures(throttleKey);
			reply.setCookie(SESSION_COOKIE_NAME, result.token, SESSION_COOKIE_OPTIONS);
			return reply.send({ recoveryCodes: result.codes });
		},
	);

	app.delete(
		path,
		{
			schema: {
				tags: ['Auth'],
				body: twoFactorDisableBodySchema,
				response: { 204: noContentResponse, 400: badRequestSchema, 403: forbiddenSchema, 429: tooManyRequestsSchema },
			},
		},
		async (request, reply) => {
			const session = ownSession(request);
			if (!session) return reply.status(403).send({ message: ownSessionMessage });
			const user = getAccount(session.userId);
			if (!user) return reply.status(403).send({ message: ownSessionMessage });
			const throttleKey = `two-factor-settings:${session.userId}`;
			if (getAuthThrottleRemainingMs(throttleKey) > 0)
				return reply.status(429).send({ message: tooManyAttemptsMessage });
			const validPassword = await verifyPassword(request.body.password, user.password);
			const key = await getTwoFactorKey();
			if (getAuthThrottleRemainingMs(throttleKey) > 0)
				return reply.status(429).send({ message: tooManyAttemptsMessage });
			const result = db.transaction(
				() => {
					if (!getSessionByToken(session.sessionToken) || getAccount(session.userId)?.password !== user.password)
						return 'signed-out';
					const factor = getTwoFactor(session.userId);
					if (!factor || factor.last_used_step === null) return 'disabled';
					if (!validPassword || !consumeSecondFactor(factor, request.body.code, key)) return 'invalid';
					db.delete(twoFactor).where(eq(twoFactor.user_id, session.userId)).run();
					recordAuditLogFromRequest(request, {
						action: AUDIT_ACTIONS.USER_TWO_FACTOR_DISABLED,
						targetType: 'user',
						targetUuid: user.uuid,
					});
					return 'disabled';
				},
				{ behavior: 'immediate' },
			);
			if (result === 'signed-out') return reply.status(403).send({ message: ownSessionMessage });
			if (result === 'invalid') {
				recordAuthFailure(throttleKey);
				return reply
					.status(400)
					.send({ message: 'Enter your current password and a valid authenticator or recovery code.' });
			}
			clearAuthFailures(throttleKey);
			return reply.status(204).send();
		},
	);
};

export default route;
