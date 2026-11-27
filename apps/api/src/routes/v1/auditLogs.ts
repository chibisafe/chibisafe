import { and, count, desc, eq, gte, lte } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { apiKeys } from '@/db/schema/apiKeys.ts';
import { auditLogs } from '@/db/schema/auditLogs.ts';
import { users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { auditLogGetQuerySchema, auditLogsGetResponseSchema } from '@/schemas/auditLogs.ts';
import { badRequestSchema, internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { redactAuditMetadata } from '@/util/auditLogs.ts';
import { applyPrivateNoStoreHeaders } from '@/util/cache.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.addHook('onRequest', async (_request, reply) => {
		applyPrivateNoStoreHeaders(reply);
	});

	app.get(
		'/api/v1/audit-logs',
		{
			schema: {
				querystring: auditLogGetQuerySchema,
				response: {
					200: auditLogsGetResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Audit Logs'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { permissions } = request;

			if (!permissions?.canManageUsers) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const { action, actorUuid, dateFrom, dateTo, limit = 50, offset = 0, targetType } = request.query;
			if (dateFrom && dateTo && new Date(dateFrom) > new Date(dateTo))
				return reply.status(400).send({ message: 'Start date must be before or equal to end date.' });
			const filters = and(
				action ? eq(auditLogs.action, action) : undefined,
				targetType ? eq(auditLogs.target_type, targetType) : undefined,
				dateFrom ? gte(auditLogs.created_at, new Date(dateFrom)) : undefined,
				dateTo ? lte(auditLogs.created_at, new Date(dateTo)) : undefined,
				actorUuid ? eq(users.uuid, actorUuid) : undefined,
			);

			const pagination = db
				.select({ id: auditLogs.id })
				.from(auditLogs)
				.leftJoin(users, eq(auditLogs.actor_user_id, users.id))
				.where(filters)
				.orderBy(desc(auditLogs.created_at), desc(auditLogs.id))
				.limit(limit)
				.offset(offset)
				.as('audit_logs_pagination');

			const countQuery = db
				.select({ count: count() })
				.from(auditLogs)
				.leftJoin(users, eq(auditLogs.actor_user_id, users.id))
				.where(filters)
				.get();

			const results = db
				.select({
					uuid: auditLogs.uuid,
					action: auditLogs.action,
					authMethod: auditLogs.actor_auth_method,
					targetType: auditLogs.target_type,
					targetUuid: auditLogs.target_uuid,
					metadata: auditLogs.metadata,
					requestIp: auditLogs.request_ip,
					userAgent: auditLogs.user_agent,
					createdAt: auditLogs.created_at,
					actorUser: {
						uuid: users.uuid,
						username: users.username,
					},
					actorApiKey: {
						id: apiKeys.uuid,
						name: apiKeys.name,
					},
				})
				.from(auditLogs)
				.leftJoin(users, eq(auditLogs.actor_user_id, users.id))
				.leftJoin(apiKeys, eq(auditLogs.actor_api_key_id, apiKeys.id))
				.innerJoin(pagination, eq(auditLogs.id, pagination.id))
				.orderBy(desc(auditLogs.created_at), desc(auditLogs.id))
				.all();

			return reply.send(
				auditLogsGetResponseSchema.parse({
					count: countQuery?.count ?? 0,
					results: results.map((auditLog) => ({
						...auditLog,
						action: auditLog.action,
						actorUser: auditLog.actorUser?.uuid
							? {
									uuid: auditLog.actorUser.uuid,
									username: auditLog.actorUser.username ?? '',
								}
							: null,
						actorApiKey: auditLog.actorApiKey?.id
							? {
									id: auditLog.actorApiKey.id,
									name: auditLog.actorApiKey.name,
								}
							: null,
						metadata: redactAuditMetadata(
							auditLog.action,
							auditLog.metadata ? (JSON.parse(auditLog.metadata) as Record<string, unknown>) : null,
						),
					})),
				}),
			);
		},
	);
};

export default route;
