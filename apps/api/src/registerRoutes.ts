import { glob } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type {
	FastifyInstance,
	RawReplyDefaultExpression,
	RawRequestDefaultExpression,
	RawServerDefault,
} from 'fastify';
import type { logger } from '@/logger.ts';

export type ApiApp = FastifyInstance<
	RawServerDefault,
	RawRequestDefaultExpression<RawServerDefault>,
	RawReplyDefaultExpression<RawServerDefault>,
	typeof logger
>;

export async function registerRoutes(app: ApiApp) {
	const routesBaseUrl = new URL('routes/', import.meta.url);
	const routesDir = fileURLToPath(routesBaseUrl);

	for await (const file of glob('**/*.ts', { cwd: routesDir })) {
		const routeModule = await import(new URL(file, routesBaseUrl).href);
		if (typeof routeModule.default !== 'function') {
			app.log.debug({ file }, 'Skipping non-route module in routes directory');
			continue;
		}

		await app.register(routeModule.default);
	}
}
