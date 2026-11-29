import type {
	AuthenticatorTransport,
	RegistrationResponseJSON,
	AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { ipBanMiddleware } from '@/middlewares/ipBan.ts';
import { loginResponseSchema } from '@/schemas/auth.ts';
import {
	badRequestSchema,
	internalServerErrorSchema,
	notFoundSchema,
	tooManyRequestsSchema,
	unauthorizedSchema,
} from '@/schemas/error.ts';
import {
	passkeyCredentialParamsSchema,
	passkeyCredentialsListResponseSchema,
	passkeyLoginVerifyBodySchema,
	passkeyRegisterVerifyBodySchema,
	passkeyRenameBodySchema,
} from '@/schemas/passkeys.ts';
import { strictObject, z } from '@/schemas/zod.ts';
import {
	createPasskey,
	deletePasskey,
	getPasskeyByCredentialId,
	getPasskeysForUser,
	listPasskeys,
	renamePasskey,
	updatePasskeyCounter,
} from '@/services/passkey.ts';
import { consumeChallenge, storeChallenge } from '@/services/passkeyChallenge.ts';
import { createSession, getSessionByToken } from '@/services/session.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { clearAuthFailures, getAuthThrottleRemainingMs, recordAuthFailure } from '@/util/authThrottle.ts';
import { getUserAuthorization } from '@/util/authz.ts';
import { ADMIN_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS } from '@/util/cookie.ts';
import { getWebAuthnConfig } from '@/util/webauthn.ts';

const MAX_ENROLLMENT_SESSION_AGE_MS = 10 * 60_000;

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(ipBanMiddleware);

	// --- Unauthenticated routes (login flow) ---

	app.post(
		'/api/v1/auth/passkey/login-options',
		{
			schema: {
				response: {
					200: strictObject({
						options: z.any(),
						challengeId: z.string(),
					}),
					500: internalServerErrorSchema,
				},
				tags: ['Auth', 'Passkey'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (_request, reply) => {
			const { rpID } = await getWebAuthnConfig();

			const options = await generateAuthenticationOptions({
				rpID,
				userVerification: 'required',
			});

			const challengeId = ulid();
			storeChallenge(`login:${challengeId}`, options.challenge);

			return reply.send({ options, challengeId });
		},
	);

	app.post(
		'/api/v1/auth/passkey/login-verify',
		{
			schema: {
				body: passkeyLoginVerifyBodySchema,
				response: {
					200: loginResponseSchema,
					400: badRequestSchema,
					429: tooManyRequestsSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Auth', 'Passkey'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { credential, challengeId } = request.body as {
				credential: AuthenticationResponseJSON;
				challengeId: string;
			};
			const throttleKey = `passkey-ip:${request.ip ?? 'unknown'}`;
			const { rpID, expectedOrigin } = await getWebAuthnConfig();

			if (getAuthThrottleRemainingMs(throttleKey) > 0) {
				return reply.status(429).send({ message: 'Too many passkey attempts' });
			}

			const expectedChallenge = consumeChallenge(`login:${challengeId}`);
			if (!expectedChallenge) {
				return reply.status(400).send({ message: 'Challenge expired or invalid.' });
			}

			const dbPasskey = getPasskeyByCredentialId(credential.id);
			if (!dbPasskey) {
				recordAuthFailure(throttleKey);
				return reply.status(401).send({ message: 'Passkey not recognized.' });
			}

			let counter: number;
			try {
				const verification = await verifyAuthenticationResponse({
					response: credential,
					expectedChallenge,
					expectedOrigin,
					expectedRPID: rpID,
					requireUserVerification: true,
					credential: {
						id: dbPasskey.credential_id,
						publicKey: new Uint8Array(Buffer.from(dbPasskey.public_key, 'base64url')),
						counter: dbPasskey.counter,
						transports: dbPasskey.transports
							? (JSON.parse(dbPasskey.transports) as AuthenticatorTransport[])
							: undefined,
					},
				});

				if (!verification.verified || !verification.authenticationInfo) {
					recordAuthFailure(throttleKey);
					return await reply.status(401).send({ message: 'Passkey verification failed.' });
				}

				counter = verification.authenticationInfo.newCounter;
			} catch {
				recordAuthFailure(throttleKey);
				return reply.status(401).send({ message: 'Passkey verification failed.' });
			}

			const authenticated = db.transaction(
				() => {
					const user = db
						.select({ id: users.id, uuid: users.uuid, username: users.username, banned: users.banned })
						.from(users)
						.where(eq(users.id, dbPasskey.user_id))
						.get();
					if (!user || user.banned || !updatePasskeyCounter(dbPasskey.id, dbPasskey.counter, counter)) return null;
					return { user, session: createSession(user.id, request.ip ?? null, request.headers['user-agent'] ?? null) };
				},
				{ behavior: 'immediate' },
			);
			if (!authenticated)
				return reply.status(401).send({ message: 'Passkey or account access changed. Sign in again.' });
			const { user: dbUser, session } = authenticated;
			clearAuthFailures(throttleKey);
			reply.clearCookie(ADMIN_SESSION_COOKIE_NAME, { path: '/' });
			reply.setCookie(SESSION_COOKIE_NAME, session.token, SESSION_COOKIE_OPTIONS);

			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.PASSKEY_LOGIN,
				targetType: 'user',
				targetUuid: dbUser.uuid,
			});

			const authorization = getUserAuthorization(dbUser.id);

			return reply.send({
				user: {
					uuid: dbUser.uuid,
					username: dbUser.username,
					banned: Boolean(dbUser.banned),
					...authorization,
				},
			});
		},
	);

	// --- Authenticated routes (registration + management) ---

	await app.register(async (authedApp) => {
		await authedApp.register(authMiddleware);
		authedApp.addHook('preHandler', (request, reply, done) => {
			if (request.authMethod !== 'session' || request.impersonatedBy) {
				void reply.status(403).send({ message: 'Sign in with your own account to manage passkeys.' });
				return;
			}

			if (
				request.method !== 'GET' &&
				(!request.sessionCreatedAt || Date.now() - request.sessionCreatedAt.getTime() > MAX_ENROLLMENT_SESSION_AGE_MS)
			) {
				void reply.status(403).send({ message: 'Sign in again before changing passkeys.' });
				return;
			}

			done();
		});

		authedApp.post(
			'/api/v1/auth/passkey/register-options',
			{
				schema: {
					response: {
						200: strictObject({ options: z.any() }),
						401: unauthorizedSchema,
						500: internalServerErrorSchema,
					},
					tags: ['Auth', 'Passkey'],
				} satisfies FastifyZodOpenApiSchema,
			},
			async (request, reply) => {
				const { rpID, rpName } = await getWebAuthnConfig();

				const dbUser = db
					.select({ uuid: users.uuid, username: users.username })
					.from(users)
					.where(eq(users.id, request.userId!))
					.get();

				if (!dbUser) {
					return reply.status(401).send({ message: 'Unauthorized' });
				}

				const existingPasskeys = getPasskeysForUser(request.userId!);

				const options = await generateRegistrationOptions({
					rpName,
					rpID,
					userName: dbUser.username,
					userID: new TextEncoder().encode(dbUser.uuid),
					excludeCredentials: existingPasskeys.map((pk) => ({
						id: pk.credential_id,
						transports: pk.transports ? (JSON.parse(pk.transports) as AuthenticatorTransport[]) : undefined,
					})),
					authenticatorSelection: {
						residentKey: 'preferred',
						userVerification: 'required',
					},
				});

				storeChallenge(`register:${request.cookies[SESSION_COOKIE_NAME]}`, options.challenge);

				return reply.send({ options });
			},
		);

		authedApp.post(
			'/api/v1/auth/passkey/register-verify',
			{
				schema: {
					body: passkeyRegisterVerifyBodySchema,
					response: {
						200: strictObject({
							uuid: z.string(),
							name: z.string().nullable(),
							deviceType: z.string(),
							backedUp: z.boolean(),
							createdAt: z.string(),
						}),
						400: badRequestSchema,
						401: unauthorizedSchema,
						500: internalServerErrorSchema,
					},
					tags: ['Auth', 'Passkey'],
				} satisfies FastifyZodOpenApiSchema,
			},
			async (request, reply) => {
				const { credential, name } = request.body as {
					credential: RegistrationResponseJSON;
					name?: string;
				};
				const { rpID, expectedOrigin } = await getWebAuthnConfig();

				const expectedChallenge = consumeChallenge(`register:${request.cookies[SESSION_COOKIE_NAME]}`);
				if (!expectedChallenge) {
					return reply.status(400).send({ message: 'Challenge expired or invalid.' });
				}

				try {
					const verification = await verifyRegistrationResponse({
						response: credential,
						expectedChallenge,
						expectedOrigin,
						expectedRPID: rpID,
						requireUserVerification: true,
					});

					if (!verification.verified || !verification.registrationInfo) {
						return await reply.status(400).send({ message: 'Registration verification failed.' });
					}

					const { registrationInfo } = verification;

					const passkey = db.transaction(
						() => {
							const session = request.sessionToken && getSessionByToken(request.sessionToken);
							if (
								!session ||
								session.id !== request.sessionId ||
								session.user_id !== request.userId ||
								session.impersonated_by !== null ||
								!session.created_at ||
								Date.now() - session.created_at.getTime() > MAX_ENROLLMENT_SESSION_AGE_MS
							)
								return null;
							return createPasskey(session.user_id, {
								credentialId: registrationInfo.credential.id,
								publicKey: Buffer.from(registrationInfo.credential.publicKey).toString('base64url'),
								counter: registrationInfo.credential.counter,
								transports: registrationInfo.credential.transports,
								deviceType: registrationInfo.credentialDeviceType,
								backedUp: registrationInfo.credentialBackedUp,
								name,
							});
						},
						{ behavior: 'immediate' },
					);

					if (!passkey) {
						return await reply.status(401).send({ message: 'Session changed. Sign in again.' });
					}

					recordAuditLogFromRequest(request, {
						action: AUDIT_ACTIONS.PASSKEY_REGISTERED,
						targetType: 'passkey',
						targetUuid: passkey.uuid,
					});

					return await reply.send({
						uuid: passkey.uuid,
						name: passkey.name,
						deviceType: passkey.device_type,
						backedUp: Boolean(passkey.backed_up),
						createdAt: passkey.created_at?.toISOString() ?? new Date().toISOString(),
					});
				} catch {
					return reply.status(400).send({ message: 'Registration verification failed.' });
				}
			},
		);

		authedApp.get(
			'/api/v1/auth/passkey/credentials',
			{
				schema: {
					response: {
						200: passkeyCredentialsListResponseSchema,
						401: unauthorizedSchema,
					},
					tags: ['Auth', 'Passkey'],
				} satisfies FastifyZodOpenApiSchema,
			},
			(request, reply) => {
				const credentials = listPasskeys(request.userId!);

				return reply.send(
					credentials.map((cred) => ({
						uuid: cred.uuid,
						name: cred.name,
						deviceType: cred.device_type,
						backedUp: Boolean(cred.backed_up),
						transports: cred.transports ? (JSON.parse(cred.transports) as string[]) : null,
						createdAt: cred.created_at?.toISOString() ?? new Date().toISOString(),
					})),
				);
			},
		);

		authedApp.delete(
			'/api/v1/auth/passkey/credentials/:uuid',
			{
				schema: {
					params: passkeyCredentialParamsSchema,
					response: {
						204: z.any(),
						401: unauthorizedSchema,
						404: notFoundSchema,
					},
					tags: ['Auth', 'Passkey'],
				} satisfies FastifyZodOpenApiSchema,
			},
			(request, reply) => {
				const { uuid } = request.params as { uuid: string };
				const result = deletePasskey(uuid, request.userId!);

				if (result.changes === 0) {
					return reply.status(404).send({ message: 'Passkey not found.' });
				}

				recordAuditLogFromRequest(request, {
					action: AUDIT_ACTIONS.PASSKEY_DELETED,
					targetType: 'passkey',
					targetUuid: uuid,
				});

				return reply.status(204).send();
			},
		);

		authedApp.patch(
			'/api/v1/auth/passkey/credentials/:uuid',
			{
				schema: {
					params: passkeyCredentialParamsSchema,
					body: passkeyRenameBodySchema,
					response: {
						204: z.any(),
						401: unauthorizedSchema,
						404: notFoundSchema,
					},
					tags: ['Auth', 'Passkey'],
				} satisfies FastifyZodOpenApiSchema,
			},
			(request, reply) => {
				const { uuid } = request.params as { uuid: string };
				const { name } = request.body as { name: string };
				const result = renamePasskey(uuid, request.userId!, name);

				if (result.changes === 0) {
					return reply.status(404).send({ message: 'Passkey not found.' });
				}

				return reply.status(204).send();
			},
		);
	});
};

export default route;
