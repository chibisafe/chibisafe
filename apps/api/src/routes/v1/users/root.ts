import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { roles, rolesToUsers } from '@/db/schema/roles.ts';
import { users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { userGetParamsSchema, userGetResponseSchema } from '@/schemas/users.ts';
import { jsonUuidNameArray } from '@/util/sqlSelections.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.get(
		'/api/v1/users/:uuid',
		{
			schema: {
				params: userGetParamsSchema,
				response: {
					200: userGetResponseSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Users'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { permissions } = request;

			if (!permissions?.canManageUsers) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbUser = db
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
				.where(eq(users.uuid, uuid))
				.get();

			if (!dbUser) {
				return reply.status(404).send({ message: 'User not found' });
			}

			return reply.send({
				...dbUser,
				username: dbUser.username,
				banned: Boolean(dbUser.banned),
			});
		},
	);
};

export default route;
