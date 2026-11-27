import { count, desc, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { ipBans } from '@/db/schema/ipBans.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { ipBansGetResponseSchema, ipBansPostBodySchema, ipBansPostResponseSchema } from '@/schemas/ipBans.ts';
import { paginationQuerySchema } from '@/schemas/query.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.addHook('onRequest', async (_request, reply) => {
		reply.header('Cache-Control', 'no-store');
	});

	app.post(
		'/api/v1/ip-bans',
		{
			schema: {
				body: ipBansPostBodySchema,
				response: {
					200: ipBansPostResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['IP Bans'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { ip, reason } = request.body;
			const { permissions } = request;

			if (!permissions?.canManageIPBans) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			if (db.select({ id: ipBans.id }).from(ipBans).where(eq(ipBans.ip, ip)).get())
				return reply.status(400).send({ message: 'This IP address is already banned.' });
			const returningIPBan = db
				.insert(ipBans)
				.values({
					uuid: ulid(),
					ip,
					...(reason === undefined ? {} : { reason }),
				})
				.returning({
					uuid: ipBans.uuid,
					ip: ipBans.ip,
					reason: ipBans.reason,
					createdAt: ipBans.created_at,
					updatedAt: ipBans.updated_at,
				})
				.get();

			if (returningIPBan) {
				recordAuditLogFromRequest(request, {
					action: AUDIT_ACTIONS.IP_BAN_CREATED,
					targetType: 'ip_ban',
					targetUuid: returningIPBan.uuid,
					metadata: { ip, reason: reason ?? null },
				});
				return reply.send(returningIPBan);
			}

			return reply.status(500).send({ message: 'Internal Server Error' });
		},
	);

	app.get(
		'/api/v1/ip-bans',
		{
			schema: {
				querystring: paginationQuerySchema,
				response: {
					200: ipBansGetResponseSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['IP Bans'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { limit = 50, offset = 0 } = request.query;
			const { permissions } = request;

			if (!permissions?.canManageIPBans) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const pagination = db
				.select({
					id: ipBans.id,
				})
				.from(ipBans)
				.orderBy(desc(ipBans.created_at), desc(ipBans.id))
				.limit(limit)
				.offset(offset)
				.as('pagination');

			const countQuery = db.select({ count: count() }).from(ipBans).get();
			const ipBansQuery = db
				.select({
					uuid: ipBans.uuid,
					ip: ipBans.ip,
					reason: ipBans.reason,
					createdAt: ipBans.created_at,
					updatedAt: ipBans.updated_at,
				})
				.from(ipBans)
				.innerJoin(pagination, eq(ipBans.id, pagination.id))
				.orderBy(desc(ipBans.created_at), desc(ipBans.id))
				.all();

			return reply.send({ count: countQuery?.count ?? 0, results: ipBansQuery });
		},
	);
};

export default route;
