import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { rolePermissionColumns, roles } from '@/db/schema/roles.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import {
	badRequestSchema,
	forbiddenSchema,
	internalServerErrorSchema,
	notFoundSchema,
	unauthorizedSchema,
} from '@/schemas/error.ts';
import {
	roleGetParamsSchema,
	roleGetResponseSchema,
	roleDeleteParamsSchema,
	rolePatchParamsSchema,
	rolePatchBodySchema,
	rolePatchResponseSchema,
} from '@/schemas/roles.ts';
import {
	AdministrationError,
	assertPermissionDominance,
	assertPermissionGrant,
	preserveManagementAccess,
	validateRoleName,
} from '@/util/adminAccess.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { bumpRoleAudience, getRoleMemberIds } from '@/util/roleCache.ts';
import { toRolePermissionUpdate } from '@/util/rolePermissions.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.get(
		'/api/v1/roles/:uuid',
		{
			schema: {
				params: roleGetParamsSchema,
				response: {
					200: roleGetResponseSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Roles'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { permissions } = request;

			if (!permissions?.canManageRoles) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbRole = db
				.select({
					uuid: roles.uuid,
					name: roles.name,
					storageQuota: roles.storage_quota,
					permissions: rolePermissionColumns,
				})
				.from(roles)
				.where(eq(roles.uuid, uuid))
				.get();

			if (!dbRole) {
				return reply.status(404).send({ message: 'Role not found' });
			}

			return reply.send(dbRole);
		},
	);

	app.patch(
		'/api/v1/roles/:uuid',
		{
			schema: {
				params: rolePatchParamsSchema,
				body: rolePatchBodySchema,
				response: {
					200: rolePatchResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Roles'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { name, storageQuota, permissions: rolePermissionsPatch } = request.body;
			const { permissions } = request;

			if (!permissions?.canManageRoles) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbRole = db
				.select({
					id: roles.id,
					name: roles.name,
					permissions: rolePermissionColumns,
				})
				.from(roles)
				.where(eq(roles.uuid, uuid))
				.get();

			if (!dbRole) {
				return reply.status(404).send({ message: 'Role not found' });
			}

			assertPermissionDominance(permissions, dbRole.permissions, 'role');
			assertPermissionGrant(permissions, rolePermissionsPatch ?? {});
			const permissionUpdate = toRolePermissionUpdate(rolePermissionsPatch ?? {});
			if (name === undefined && storageQuota === undefined && Object.keys(permissionUpdate).length === 0) {
				return reply.status(400).send({ message: 'At least one role field is required' });
			}

			if (name !== undefined) validateRoleName(name, dbRole);
			preserveManagementAccess(() =>
				db
					.update(roles)
					.set({
						...(name === undefined ? {} : { name }),
						...(storageQuota === undefined ? {} : { storage_quota: storageQuota }),
						...permissionUpdate,
					})
					.where(eq(roles.id, dbRole.id))
					.run(),
			);
			const returningRole = db
				.select({
					uuid: roles.uuid,
					name: roles.name,
					storageQuota: roles.storage_quota,
					permissions: rolePermissionColumns,
				})
				.from(roles)
				.where(eq(roles.id, dbRole.id))
				.get();

			if (returningRole) {
				await bumpRoleAudience(getRoleMemberIds(dbRole.id));
				recordAuditLogFromRequest(request, {
					action: AUDIT_ACTIONS.ROLE_UPDATED,
					metadata: request.body,
					targetType: 'role',
					targetUuid: uuid,
				});
				return reply.send(returningRole);
			}

			return reply.status(500).send({ message: 'Internal Server Error' });
		},
	);

	app.delete(
		'/api/v1/roles/:uuid',
		{
			schema: {
				params: roleDeleteParamsSchema,
				response: {
					204: { description: 'No content' },
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Roles'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { permissions } = request;

			if (!permissions?.canManageRoles) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbRole = db
				.select({
					id: roles.id,
					name: roles.name,
					permissions: rolePermissionColumns,
				})
				.from(roles)
				.where(eq(roles.uuid, uuid))
				.get();

			if (!dbRole) {
				return reply.status(404).send({ message: 'Role not found' });
			}

			assertPermissionDominance(permissions, dbRole.permissions, 'role');
			if (['admin', 'user'].includes(dbRole.name)) throw new AdministrationError('Built-in roles cannot be deleted.');
			const memberIds = getRoleMemberIds(dbRole.id);
			preserveManagementAccess(() => db.delete(roles).where(eq(roles.id, dbRole.id)).run());
			await bumpRoleAudience(memberIds);
			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.ROLE_DELETED,
				targetType: 'role',
				targetUuid: uuid,
			});

			return reply.status(204).send();
		},
	);
};

export default route;
