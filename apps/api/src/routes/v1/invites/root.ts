import { and, eq, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { userInvites } from '@/db/schema/userInvites.ts';
import { users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import {
	badRequestSchema,
	conflictSchema,
	internalServerErrorSchema,
	notFoundSchema,
	unauthorizedSchema,
} from '@/schemas/error.ts';
import {
	inviteDeleteParamsSchema,
	inviteGetParamsSchema,
	inviteGetResponseSchema,
	invitePatchBodySchema,
	invitePatchParamsSchema,
	invitePatchResponseSchema,
} from '@/schemas/invites.ts';
import { inviteSelection } from '@/services/invite.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { normalizeUserSummary } from '@/util/responseMappers.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.get(
		'/api/v1/invites/:uuid',
		{
			schema: {
				params: inviteGetParamsSchema,
				response: {
					200: inviteGetResponseSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Invites'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { permissions } = request;

			if (!permissions?.canManageUsers) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const invitees = alias(users, 'invitees');
			const dbInvite = db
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
				.where(eq(userInvites.uuid, uuid))
				.get();

			if (!dbInvite) {
				return reply.status(404).send({ message: 'Invite not found' });
			}

			const formattedResult = {
				...dbInvite,
				user: normalizeUserSummary(dbInvite.user),
				invitee: normalizeUserSummary(dbInvite.invitee),
			};

			return formattedResult;
		},
	);

	app.patch(
		'/api/v1/invites/:uuid',
		{
			schema: {
				params: invitePatchParamsSchema,
				body: invitePatchBodySchema,
				response: {
					200: invitePatchResponseSchema,
					400: badRequestSchema,
					409: conflictSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Invites'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { expiresAt } = request.body;
			const { permissions } = request;
			const expiresAtDate = expiresAt ? new Date(expiresAt) : null;
			if (expiresAtDate && expiresAtDate.getTime() <= Date.now()) {
				return reply.status(400).send({ message: 'Invite expiry must be in the future.' });
			}

			if (!permissions?.canManageUsers) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbInvite = db.select({ id: userInvites.id }).from(userInvites).where(eq(userInvites.uuid, uuid)).get();

			if (!dbInvite) {
				return reply.status(404).send({ message: 'Invite not found' });
			}

			const returningInvite = db
				.update(userInvites)
				.set({ expires_at: expiresAtDate })
				.where(and(eq(userInvites.id, dbInvite.id), isNull(userInvites.redeemed_at), isNull(userInvites.revoked_at)))
				.returning({
					...inviteSelection,
				})
				.get();

			if (returningInvite) {
				recordAuditLogFromRequest(request, {
					action: AUDIT_ACTIONS.INVITE_UPDATED,
					metadata: {
						expiresAt: returningInvite.expiresAt,
					},
					targetType: 'invite',
					targetUuid: returningInvite.uuid,
				});

				return reply.send(returningInvite);
			}

			return reply.status(409).send({ message: 'Redeemed or revoked invites cannot be edited.' });
		},
	);

	app.delete(
		'/api/v1/invites/:uuid',
		{
			schema: {
				params: inviteDeleteParamsSchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Invites'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { permissions } = request;

			if (!permissions?.canManageUsers) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbInvite = db
				.select({
					id: userInvites.id,
					uuid: userInvites.uuid,
				})
				.from(userInvites)
				.where(eq(userInvites.uuid, uuid))
				.get();

			if (!dbInvite) {
				return reply.status(404).send({ message: 'Invite not found' });
			}

			db.transaction((tx) => {
				const result = tx
					.update(userInvites)
					.set({ revoked_at: new Date() })
					.where(and(eq(userInvites.id, dbInvite.id), isNull(userInvites.revoked_at), isNull(userInvites.redeemed_at)))
					.run();
				if (result.changes)
					recordAuditLogFromRequest(request, {
						action: AUDIT_ACTIONS.INVITE_REVOKED,
						targetType: 'invite',
						targetUuid: dbInvite.uuid,
					});
			});

			return reply.status(204).send();
		},
	);
};

export default route;
