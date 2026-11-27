import { eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import { db } from '@/db/db.ts';
import { ipBans } from '@/db/schema/ipBans.ts';

const middleware: FastifyPluginAsync<{ readonly passThrough?: boolean }> = async (app, { passThrough = false }) => {
	app.addHook('preHandler', async (request, reply) => {
		if (!passThrough) {
			const dbIPBan = db.select({ ip: ipBans.ip }).from(ipBans).where(eq(ipBans.ip, request.ip)).get();

			if (dbIPBan) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}
		}
	});
};

export const ipBanMiddleware = fp(middleware);
