import { eq, or } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { sessions, users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, forbiddenSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { userPatchBodySchema, userPatchParamsSchema, userPatchResponseSchema } from '@/schemas/users.ts';
import { assertPermissionDominance, preserveManagementAccess } from '@/util/adminAccess.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { getUserAuthorization } from '@/util/authz.ts';
import { bumpViewerResources } from '@/util/cache.ts';
import { notifyUserAccessChanged } from '@/util/serverEvents.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.patch(
		'/api/v1/users/:uuid',
		{
			schema: {
				tags: ['Users'],
				params: userPatchParamsSchema,
				body: userPatchBodySchema,
				response: {
					200: userPatchResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					404: notFoundSchema,
				},
			},
		},
		async (request, reply) => {
			if (!request.permissions?.canManageUsers)
				return reply.status(403).send({ message: 'User management permission is required.' });
			if (request.impersonatedBy)
				return reply.status(403).send({ message: 'Return to your account before changing user access.' });
			const target = db.select().from(users).where(eq(users.uuid, request.params.uuid)).get();
			if (!target) return reply.status(404).send({ message: 'User not found.' });
			assertPermissionDominance(request.permissions, getUserAuthorization(target.id).permissions, 'user');
			const { banned } = request.body;
			if (banned && target.id === request.userId)
				return reply.status(400).send({ message: 'You cannot ban your own account.' });
			const affectedUsers = new Set([target.id]);
			preserveManagementAccess(() => {
				if (banned) {
					for (const session of db
						.select({ userId: sessions.user_id })
						.from(sessions)
						.where(or(eq(sessions.user_id, target.id), eq(sessions.impersonated_by, target.id)))
						.all())
						affectedUsers.add(session.userId);
					db.delete(sessions)
						.where(or(eq(sessions.user_id, target.id), eq(sessions.impersonated_by, target.id)))
						.run();
				}
				if (Boolean(target.banned) === banned) return;
				db.update(users).set({ banned, updated_at: new Date() }).where(eq(users.id, target.id)).run();
				recordAuditLogFromRequest(request, {
					action: banned ? AUDIT_ACTIONS.USER_BANNED : AUDIT_ACTIONS.USER_UNBANNED,
					targetType: 'user',
					targetUuid: target.uuid,
				});
			});
			for (const userId of affectedUsers) notifyUserAccessChanged(userId);
			await bumpViewerResources(target.id);
			const updated = db.select().from(users).where(eq(users.id, target.id)).get()!;
			return reply.header('Cache-Control', 'no-store').send({
				uuid: updated.uuid,
				username: updated.username,
				banned: Boolean(updated.banned),
				createdAt: updated.created_at,
				updatedAt: updated.updated_at,
			});
		},
	);
};
export default route;
