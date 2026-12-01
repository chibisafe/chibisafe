import { count, desc, eq, inArray, sql, sum } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { fileMetadata, files } from '@/db/schema/files.ts';
import { rolePermissionColumns, roles, rolesToUsers } from '@/db/schema/roles.ts';
import { users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, forbiddenSchema, internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { paginationQuerySchema } from '@/schemas/query.ts';
import { usersGetResponseSchema, usersPostBodySchema, usersPostResponseSchema } from '@/schemas/users.ts';
import { hashPassword } from '@/services/password.ts';
import { ensureDefaultAppRole } from '@/services/role.ts';
import { AdministrationError, assertPermissionGrant } from '@/util/adminAccess.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import {
	bumpRevision,
	createResponseCacheKey,
	getRevisionToken,
	sendCachedJsonResponse,
	getUsersRevisionKey,
	getViewerRevisionKey,
	getViewerScope,
} from '@/util/cache.ts';
import { currentRequestPermissions } from '@/util/requestAuthorization.ts';
import { jsonUuidNameArray } from '@/util/sqlSelections.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/users',
		{
			schema: {
				body: usersPostBodySchema,
				response: {
					200: usersPostResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Users'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { username, password, roleUuids } = request.body;
			const { permissions } = request;

			if (!permissions?.canManageUsers) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			if (roleUuids?.length && !permissions.canManageRoles) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const normalizedUsername = username.toLowerCase();
			const existingUser = db.select({ id: users.id }).from(users).where(eq(users.username, normalizedUsername)).get();

			if (existingUser) {
				return reply.status(400).send({ message: 'Username already taken.' });
			}

			const hashedPassword = await hashPassword(password);
			const defaultRole = roleUuids?.length ? undefined : await ensureDefaultAppRole();
			const newUser = db.transaction((tx) => {
				const currentPermissions = currentRequestPermissions(request);
				if (!currentPermissions?.canManageUsers || (roleUuids?.length && !currentPermissions.canManageRoles))
					return null;
				const uniqueRoleUuids = [...new Set(roleUuids ?? [])];
				const selectedRoles = tx
					.select({ id: roles.id, permissions: rolePermissionColumns })
					.from(roles)
					.where(defaultRole ? eq(roles.id, defaultRole.id) : inArray(roles.uuid, uniqueRoleUuids))
					.all();
				if (selectedRoles.length !== (defaultRole ? 1 : uniqueRoleUuids.length))
					throw new AdministrationError('One or more roles do not exist.');
				for (const role of selectedRoles) assertPermissionGrant(currentPermissions, role.permissions);
				if (tx.select({ id: users.id }).from(users).where(eq(users.username, normalizedUsername)).get())
					throw new AdministrationError('Username already taken.');
				const user = tx
					.insert(users)
					.values({ uuid: ulid(), username: normalizedUsername, password: hashedPassword, created_at: new Date() })
					.returning({
						id: users.id,
						uuid: users.uuid,
						username: users.username,
						banned: users.banned,
						created_at: users.created_at,
						updated_at: users.updated_at,
					})
					.get()!;
				tx.insert(rolesToUsers)
					.values(selectedRoles.map((role) => ({ role_id: role.id, user_id: user.id })))
					.run();
				return user;
			});
			if (!newUser) return reply.status(401).send({ message: 'Your authorization changed. Sign in again.' });

			const userWithRoles = db
				.select({
					uuid: users.uuid,
					username: users.username,
					banned: users.banned,
					roles: jsonUuidNameArray(roles.uuid, roles.name),
					createdAt: users.created_at,
					updatedAt: users.updated_at,
				})
				.from(users)
				.leftJoin(rolesToUsers, eq(users.id, rolesToUsers.user_id))
				.leftJoin(roles, eq(rolesToUsers.role_id, roles.id))
				.where(eq(users.id, newUser.id))
				.get();

			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.USER_CREATED,
				metadata: {
					roleUuids: roleUuids ?? [],
					username: normalizedUsername,
				},
				targetType: 'user',
				targetUuid: newUser.uuid,
			});
			await bumpRevision(getUsersRevisionKey(), getViewerRevisionKey(newUser.id));

			return reply.send({
				uuid: userWithRoles?.uuid ?? newUser.uuid,
				username: userWithRoles?.username ?? normalizedUsername,
				banned: Boolean(userWithRoles?.banned),
				roles: userWithRoles?.roles ?? [],
				createdAt: userWithRoles?.createdAt ?? newUser.created_at,
				updatedAt: userWithRoles?.updatedAt ?? newUser.updated_at,
			});
		},
	);

	app.get(
		'/api/v1/users',
		{
			schema: {
				querystring: paginationQuerySchema,
				response: {
					200: usersGetResponseSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Users'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { limit = 50, offset = 0 } = request.query;
			const { permissions, userId } = request;

			if (!permissions?.canManageUsers) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}
			const cacheKey = createResponseCacheKey({
				scope: getViewerScope(userId),
				route: '/api/v1/users',
				query: { limit, offset },
				revisions: await getRevisionToken(getUsersRevisionKey()),
			});

			return sendCachedJsonResponse({
				audience: 'private',
				cacheKey,
				reply,
				request,
				logger: request.log,
				load: () => {
					const pagination = db
						.select({
							id: users.id,
						})
						.from(users)
						.orderBy(desc(users.created_at), desc(users.id))
						.limit(limit)
						.offset(offset)
						.as('pagination');

					const countQuery = db.select({ count: count() }).from(users).get();

					const filesCountAndSizeSubquery = db
						.select({
							user_id: files.user_id,
							filesSize: sum(fileMetadata.size).as('files_size'),
							filesCount: count(files.id).as('files_count'),
						})
						.from(files)
						.innerJoin(pagination, eq(files.user_id, pagination.id))
						.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
						.groupBy(files.user_id)
						.as('filesCountAndSizeSubquery');

					const usersQuery = db
						.select({
							uuid: users.uuid,
							username: users.username,
							banned: users.banned,
							roles: jsonUuidNameArray(roles.uuid, roles.name),
							storageQuota:
								sql<number>`CASE WHEN MIN(roles.storage_quota) < 0 THEN -1 ELSE COALESCE(MAX(roles.storage_quota), 0) END`.as(
									'storage_quota',
								),
							storageQuotaUsed: sql<number>`COALESCE(MAX(${filesCountAndSizeSubquery.filesSize}), 0)`.as(
								'storage_quota_used',
							),
							filesCount: sql<number>`COALESCE(MAX(${filesCountAndSizeSubquery.filesCount}), 0)`.as('files_count'),
							createdAt: users.created_at,
							updatedAt: users.updated_at,
						})
						.from(users)
						.leftJoin(rolesToUsers, eq(users.id, rolesToUsers.user_id))
						.leftJoin(roles, eq(rolesToUsers.role_id, roles.id))
						.leftJoin(filesCountAndSizeSubquery, eq(users.id, filesCountAndSizeSubquery.user_id))
						.innerJoin(pagination, eq(users.id, pagination.id))
						.groupBy(users.id, users.uuid, users.username, users.banned, users.created_at, users.updated_at)
						.orderBy(desc(users.created_at), desc(users.id))
						.all();

					return {
						count: countQuery?.count ?? 0,
						results: usersQuery.map((user) => ({ ...user, banned: Boolean(user.banned) })),
					};
				},
			});
		},
	);
};

export default route;
