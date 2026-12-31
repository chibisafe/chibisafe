import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import sse from '@fastify/sse';
import swagger from '@fastify/swagger';
import scalarSwagger from '@scalar/fastify-api-reference';
import fastify, { type FastifyRequest } from 'fastify';
import {
	type FastifyZodOpenApiTypeProvider,
	fastifyZodOpenApiPlugin,
	fastifyZodOpenApiTransformers,
	serializerCompiler,
	validatorCompiler,
} from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { logger } from '@/logger.ts';
import { oauthChallenge } from '@/mcp/authorization.ts';
import { findMcpOperation } from '@/mcp/catalogue.ts';
import { isMcpOriginAllowed } from '@/mcp/config.ts';
import { cronMiddleware } from '@/middlewares/cron.ts';
import { registerRoutes, type ApiApp } from '@/registerRoutes.ts';
import { ADMIN_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME } from '@/util/cookie.ts';
import { exifTool } from '@/util/exifTool.ts';
import { canPreviewVideo, getAvailableMediaPath, retryMediaCleanup } from '@/util/mediaAvailability.ts';
import { mediaRoutes } from '@/util/mediaRoutes.ts';
import { getTrustProxy } from '@/util/trustProxy.ts';
import { getTrustedOrigins, isTrustedOrigin } from '@/util/trustedOrigins.ts';
import { getUploadStorageSettings } from '@/util/uploadStorageSettings.ts';

export async function buildApp(): Promise<ApiApp> {
	getUploadStorageSettings();
	const trustedOrigins = getTrustedOrigins();
	const trustProxy = getTrustProxy();

	const app = fastify({ loggerInstance: logger, bodyLimit: 1_024 * 1_024, trustProxy });
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	app.withTypeProvider<FastifyZodOpenApiTypeProvider>();
	app.register(helmet, {
		crossOriginResourcePolicy: { policy: 'cross-origin' },
		contentSecurityPolicy: false,
		hidePoweredBy: true,
	});
	await app.register(cookie);
	app.addHook('preValidation', async (request, reply) => {
		if (
			request.headers.authorization &&
			request.routeOptions.url !== '/api/mcp' &&
			!findMcpOperation(request.method, request.routeOptions.url ?? '', request.body)
		)
			return oauthChallenge(reply);
		if (request.routeOptions.url === '/api/mcp' && !isMcpOriginAllowed(request.headers.origin)) {
			return reply.status(403).send({ message: 'MCP browser origin not allowed' });
		}
	});
	app.register(cors, {
		delegator: async (request: FastifyRequest) => {
			const trusted = isTrustedOrigin(request.headers.origin);
			const hasSessionCookie =
				request.cookies[SESSION_COOKIE_NAME] !== undefined || request.cookies[ADMIN_SESSION_COOKIE_NAME] !== undefined;
			const isSessionRoute = request.routeOptions.url?.startsWith('/api/v1/auth/');
			if (!trusted && (hasSessionCookie || isSessionRoute)) {
				throw Object.assign(new Error('Origin not allowed'), { statusCode: 403 });
			}

			return {
				origin: trusted ? true : '*',
				credentials: trusted,
				methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
				allowedHeaders: [
					'authorization',
					'content-type',
					'x-requested-with',
					'x-api-key',
					'x-files-user',
					'x-upload-session-token',
					'chibi-folder-uuid',
					'chibi-tag-uuid',
					'mcp-protocol-version',
					'mcp-session-id',
				],
				exposedHeaders: ['WWW-Authenticate', 'Mcp-Session-Id', 'Mcp-Protocol-Version'],
				maxAge: 86_400,
			};
		},
	});
	app.register(rateLimit, {
		global: true,
		errorResponseBuilder: (_request, context) =>
			Object.assign(new Error('Too many requests'), { statusCode: context.statusCode }),
	});
	app.setNotFoundHandler((_request, reply) => reply.status(404).send({ message: 'Not found' }));
	app.register(multipart, { limits: { fileSize: 90 * 1_024 * 1_024 } });
	// Fastify requires an error-handler callback.
	// eslint-disable-next-line promise/prefer-await-to-callbacks
	app.setErrorHandler((error: unknown, request, reply) => {
		request.log.error(error);
		const errorStatus = error instanceof Error && 'statusCode' in error ? error.statusCode : undefined;
		const statusCode = typeof errorStatus === 'number' && errorStatus >= 400 && errorStatus < 600 ? errorStatus : 500;
		const message = statusCode < 500 && error instanceof Error ? error.message : 'Internal Server Error';
		return reply.status(statusCode).send({ message });
	});
	app.register(fastifyZodOpenApiPlugin);
	app.register(swagger, {
		openapi: { openapi: '3.1.0', info: { title: 'Files API', version: '0.1.0' } },
		...fastifyZodOpenApiTransformers,
	});

	app.get('/api/health', async () => ({ status: 'ok' }));
	app.get('/api/ready', async (_request, reply) => {
		try {
			db.$client.prepare('SELECT 1').get();
			return { status: 'ok' };
		} catch {
			return reply.status(503).send({ status: 'unavailable' });
		}
	});

	await app.register(sse as never);

	await app.register(scalarSwagger, {
		routePrefix: '/api/docs',
		configuration: {
			spec: { url: '/api/docs/json' },
		} as never,
	});

	await registerRoutes(app);

	if (process.env.NODE_ENV !== 'production') {
		logger.debug({ trustedOrigins, trustProxy }, 'Using trusted proxy and origin settings');
	}

	await app.register(mediaRoutes, {
		root: new URL('../../../uploads', import.meta.url),
		getPath: getAvailableMediaPath,
		canPreviewVideo,
	});
	await app.register(async (cleanupApp) => {
		await cleanupApp.register(cronMiddleware, {
			name: 'retryMediaCleanup',
			pattern: '* * * * *',
			run: retryMediaCleanup,
		});
	});

	app.addHook('onClose', async () => {
		await exifTool.end();
		db.$client.close();
	});

	return app;
}
