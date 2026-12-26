import { eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { rolePermissionColumns, roles, rolesToUsers } from '@/db/schema/roles.ts';
import { users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import {
	badRequestSchema,
	forbiddenSchema,
	internalServerErrorSchema,
	notFoundSchema,
	unauthorizedSchema,
} from '@/schemas/error.ts';
import {
	userGetRolesParamsSchema,
	userRolesGetResponseSchema,
	userPatchRolesBodySchema,
	userPatchRolesParamsSchema,
} from '@/schemas/users.ts';
import { assertPermissionDominance, assertPermissionGrant, preserveManagementAccess } from '@/util/adminAccess.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { getUserAuthorization } from '@/util/authz.ts';
import { bumpRevision, getUsersRevisionKey, getViewerRevisionKey } from '@/util/cache.ts';
import { getUserFileStats } from '@/util/userFileStats.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.get(
		'/api/v1/users/:uuid/roles',
		{
			schema: {
				params: userGetRolesParamsSchema,
				response: {
					200: userRolesGetResponseSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Users'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { permissions } = request;

			if (!permissions?.canManageRoles) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbUser = db
				.select({
					id: users.id,
				})
				.from(users)
				.where(eq(users.uuid, uuid))
				.get();

			if (!dbUser) {
				return reply.status(404).send({ message: 'User not found' });
			}

			const authorization = getUserAuthorization(dbUser.id);
			const fileStats = getUserFileStats(dbUser.id);

			return reply.send({
				...authorization,
				...fileStats,
			});
		},
	);

	app.put(
		'/api/v1/users/:uuid/roles',
		{
			schema: {
				params: userPatchRolesParamsSchema,
				body: userPatchRolesBodySchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					403: forbiddenSchema,
					400: badRequestSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Users'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { uuids } = request.body;
			const { permissions } = request;

			if (!permissions?.canManageRoles) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbUser = db
				.select({
					id: users.id,
				})
				.from(users)
				.where(eq(users.uuid, uuid))
				.get();

			if (!dbUser) {
				return reply.status(404).send({ message: 'User not found' });
			}

			assertPermissionDominance(permissions, getUserAuthorization(dbUser.id).permissions, 'user');

			let dbRoles: { id: number }[] = [];
			if (uuids?.length) {
				const uniqueUuids = [...new Set(uuids)];
				const selectedRoles = db
					.select({
						id: roles.id,
						permissions: rolePermissionColumns,
					})
					.from(roles)
					.where(inArray(roles.uuid, uniqueUuids))
					.all();

				if (selectedRoles.length !== uniqueUuids.length) {
					return reply.status(400).send({ message: 'Invalid roles' });
				}
				for (const role of selectedRoles) assertPermissionGrant(permissions, role.permissions);
				dbRoles = selectedRoles;
			}

			preserveManagementAccess(() =>
				db.transaction((tx) => {
					tx.delete(rolesToUsers).where(eq(rolesToUsers.user_id, dbUser.id)).run();

					if (dbRoles.length) {
						tx.insert(rolesToUsers)
							.values(
								dbRoles.map((role) => ({
									user_id: dbUser.id,
									role_id: role.id,
								})),
							)
							.run();
					}
				}),
			);
			await bumpRevision(getUsersRevisionKey(), getViewerRevisionKey(dbUser.id));

			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.USER_ROLES_UPDATED,
				metadata: { roleUuids: uuids },
				targetType: 'user',
				targetUuid: uuid,
			});

			return reply.status(204).send();
		},
	);
};

export default route;
