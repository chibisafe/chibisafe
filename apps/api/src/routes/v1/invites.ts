import { count, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { userInvites } from '@/db/schema/userInvites.ts';
import { users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { invitesGetResponseSchema, invitesPostBodySchema, invitesPostResponseSchema } from '@/schemas/invites.ts';
import { createInvite, inviteSelection } from '@/services/invite.ts';
import { ensureDefaultAppRole } from '@/services/role.ts';
import { currentRequestPermissions } from '@/util/requestAuthorization.ts';
import { normalizeUserSummary } from '@/util/responseMappers.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/invites',
		{
			schema: {
				body: invitesPostBodySchema,
				response: {
					200: invitesPostResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Invites'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { expiresAt } = request.body;
			if (!request.permissions?.canManageUsers) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}
			if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) {
				return reply.status(400).send({ message: 'Invite expiry must be in the future.' });
			}
			await ensureDefaultAppRole();
			const permissions = currentRequestPermissions(request);
			if (!permissions?.canManageUsers) return reply.status(401).send({ message: 'Unauthorized' });
			return reply.send(
				createInvite({
					expiresAt: expiresAt === undefined ? undefined : expiresAt === null ? null : new Date(expiresAt),
					grant: {
						permissions,
						...(request.apiKey ? { apiKeyId: request.apiKey.id } : {}),
						...(request.oauth ? { oauthGrantId: request.oauth.id } : {}),
					},
					actor: {
						actorUserId: request.userId,
						actorAuthMethod: request.authMethod ?? 'session',
						actorApiKeyId: request.apiKey?.id,
						requestIp: request.ip,
						userAgent: request.headers['user-agent'],
					},
				}),
			);
		},
	);

	app.get(
		'/api/v1/invites',
		{
			schema: {
				response: {
					200: invitesGetResponseSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Invites'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { permissions } = request;

			if (!permissions?.canManageUsers) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const countQuery = db.select({ count: count() }).from(userInvites).get();
			const invitees = alias(users, 'invitees');
			const userInvitesQuery = db
				.select({
					...inviteSelection,
					user: {
						uuid: sql<string>`${users.uuid}`.as('user_uuid'),
						username: users.username,
						banned: users.banned,
						createdAt: sql<Date>`${users.created_at}`.mapWith(users.created_at).as('user_created_at'),
						updatedAt: sql<Date>`${users.updated_at}`.mapWith(users.updated_at).as('user_updated_at'),
					},
					invitee: {
						uuid: sql<string>`${invitees.uuid}`.as('invitee_uuid'),
						username: sql<string>`${invitees.username}`.as('invitee_username'),
						banned: sql<boolean>`${invitees.banned}`.mapWith(invitees.banned).as('invitee_banned'),
						createdAt: sql<Date>`${invitees.created_at}`.mapWith(invitees.created_at).as('invitee_created_at'),
						updatedAt: sql<Date>`${invitees.updated_at}`.mapWith(invitees.updated_at).as('invitee_updated_at'),
					},
				})
				.from(userInvites)
				.leftJoin(users, eq(userInvites.user_id, users.id))
				.leftJoin(invitees, eq(userInvites.invitee_id, invitees.id))
				.all();

			const formattedResults = userInvitesQuery.map((invite) => ({
				uuid: invite.uuid,
				redeemedAt: invite.redeemedAt,
				revokedAt: invite.revokedAt,
				expiresAt: invite.expiresAt,
				createdAt: invite.createdAt,
				updatedAt: invite.updatedAt,
				user: invite.user?.uuid ? normalizeUserSummary(invite.user) : null,
				invitee: invite.invitee?.uuid ? normalizeUserSummary(invite.invitee) : null,
			}));

			return reply.send({ count: countQuery?.count ?? 0, results: formattedResults });
		},
	);
};

export default route;
