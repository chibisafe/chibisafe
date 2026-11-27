import { count, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { rolePermissionColumns, roles } from '@/db/schema/roles.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, forbiddenSchema, internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { rolesGetResponseSchema, rolesPostBodySchema, rolesPostResponseSchema } from '@/schemas/roles.ts';
import { assertPermissionGrant, validateRoleName } from '@/util/adminAccess.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { toRolePermissionUpdate } from '@/util/rolePermissions.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/roles',
		{
			schema: {
				body: rolesPostBodySchema,
				response: {
					200: rolesPostResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Roles'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { name, storageQuota, permissions: rolePermissions } = request.body;
			const { permissions } = request;

			if (!permissions?.canManageRoles) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			assertPermissionGrant(permissions, {
				canUploadFiles: true,
				canCreateFolders: true,
				canCreateFolderLinks: true,
				canCreateTags: true,
				...rolePermissions,
			});
			validateRoleName(name);
			const returningRole = db.transaction((tx) => {
				const returningRole = tx
					.insert(roles)
					.values({
						uuid: ulid(),
						name,
						...(storageQuota === undefined ? {} : { storage_quota: storageQuota }),
						...toRolePermissionUpdate(rolePermissions ?? {}),
					})
					.returning({
						id: roles.id,
					})
					.get();

				if (returningRole) {
					return tx
						.select({
							uuid: roles.uuid,
							name: roles.name,
							storageQuota: roles.storage_quota,
							permissions: rolePermissionColumns,
						})
						.from(roles)
						.where(eq(roles.id, returningRole.id))
						.get();
				}

				tx.rollback();
				return null;
			});

			if (returningRole) {
				recordAuditLogFromRequest(request, {
					action: AUDIT_ACTIONS.ROLE_CREATED,
					targetType: 'role',
					targetUuid: returningRole.uuid,
				});
				return reply.send(returningRole);
			}

			return reply.status(500).send({ message: 'Internal Server Error' });
		},
	);

	app.get(
		'/api/v1/roles',
		{
			schema: {
				response: {
					200: rolesGetResponseSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Roles'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { permissions } = request;

			if (!permissions?.canManageRoles) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const countQuery = db.select({ count: count() }).from(roles).get();
			const rolesQuery = db
				.select({
					uuid: roles.uuid,
					name: roles.name,
					storageQuota: roles.storage_quota,
					permissions: rolePermissionColumns,
				})
				.from(roles)
				.orderBy(roles.name, roles.id)
				.all();

			return reply.send({ count: countQuery?.count ?? 0, results: rolesQuery });
		},
	);
};

export default route;
