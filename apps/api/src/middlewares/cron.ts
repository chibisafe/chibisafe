import { Cron } from 'croner';
import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';

declare module 'fastify' {
	interface FastifyInstance {
		cron: Record<string, Cron>;
	}
}

const middleware: FastifyPluginAsync<{
	readonly name: string;
	readonly pattern: string;
	run(): void | Promise<void>;
}> = async (app, { name, pattern, run }: { name: string; pattern: string; run(): void | Promise<void> }) => {
	const previousCron = app.cron;

	const decorator = {
		...previousCron,
		[name]: new Cron(pattern, async () => {
			await run();
		}),
	};

	app.decorate('cron', decorator);

	app.addHook('onClose', async () => {
		for (const job of Object.values(decorator)) {
			job.stop();
		}
	});
};

export const cronMiddleware = fp(middleware);
