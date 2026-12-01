import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { ipBans } from '@/db/schema/ipBans.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import {
	ipBanDeleteParamsSchema,
	ipBanGetParamsSchema,
	ipBanGetResponseSchema,
	ipBanPatchBodySchema,
	ipBanPatchParamsSchema,
	ipBanPatchResponseSchema,
} from '@/schemas/ipBans.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.addHook('onRequest', async (_request, reply) => {
		reply.header('Cache-Control', 'no-store');
	});

	app.get(
		'/api/v1/ip-bans/:uuid',
		{
			schema: {
				params: ipBanGetParamsSchema,
				response: {
					200: ipBanGetResponseSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['IP Bans'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { permissions } = request;

			if (!permissions?.canManageIPBans) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbIPBan = db
				.select({
					uuid: ipBans.uuid,
					ip: ipBans.ip,
					reason: ipBans.reason,
					createdAt: ipBans.created_at,
					updatedAt: ipBans.updated_at,
				})
				.from(ipBans)
				.where(eq(ipBans.uuid, uuid))
				.get();

			if (!dbIPBan) {
				return reply.status(404).send({ message: 'IP Ban not found' });
			}

			return reply.send(dbIPBan);
		},
	);

	app.patch(
		'/api/v1/ip-bans/:uuid',
		{
			schema: {
				params: ipBanPatchParamsSchema,
				body: ipBanPatchBodySchema,
				response: {
					200: ipBanPatchResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['IP Bans'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { ip, reason } = request.body;
			const { permissions } = request;

			if (!permissions?.canManageIPBans) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbIPBan = db.select({ id: ipBans.id, ip: ipBans.ip }).from(ipBans).where(eq(ipBans.uuid, uuid)).get();

			if (!dbIPBan) {
				return reply.status(404).send({ message: 'IP Ban not found' });
			}

			if (ip !== undefined) {
				const existing = db.select({ id: ipBans.id }).from(ipBans).where(eq(ipBans.ip, ip)).get();
				if (existing && existing.id !== dbIPBan.id)
					return reply.status(400).send({ message: 'This IP address is already banned.' });
			}
			const returningIPBan = db
				.update(ipBans)
				.set({
					...(ip === undefined ? {} : { ip }),
					...(reason === undefined ? {} : { reason }),
					updated_at: new Date(),
				})
				.where(eq(ipBans.id, dbIPBan.id))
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
					action: AUDIT_ACTIONS.IP_BAN_UPDATED,
					targetType: 'ip_ban',
					targetUuid: uuid,
					metadata: { ip: returningIPBan.ip, previousIp: dbIPBan.ip, reason: returningIPBan.reason },
				});
				return reply.send(returningIPBan);
			}

			return reply.status(500).send({ message: 'Internal Server Error' });
		},
	);

	app.delete(
		'/api/v1/ip-bans/:uuid',
		{
			schema: {
				params: ipBanDeleteParamsSchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['IP Bans'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { permissions } = request;

			if (!permissions?.canManageIPBans) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbIPBan = db.select({ id: ipBans.id, ip: ipBans.ip }).from(ipBans).where(eq(ipBans.uuid, uuid)).get();

			if (!dbIPBan) {
				return reply.status(404).send({ message: 'IP Ban not found' });
			}

			db.transaction((tx) => {
				tx.delete(ipBans).where(eq(ipBans.id, dbIPBan.id)).run();
			});

			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.IP_BAN_DELETED,
				metadata: { ip: dbIPBan.ip },
				targetType: 'ip_ban',
				targetUuid: uuid,
			});
			return reply.status(204).send();
		},
	);
};

export default route;
