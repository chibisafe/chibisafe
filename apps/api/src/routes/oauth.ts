import { timingSafeEqual } from 'node:crypto';
import formbody from '@fastify/formbody';
import { eq } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { users } from '@/db/schema/users.ts';
import { MCP_SCOPES } from '@/mcp/catalogue.ts';
import { oauthUrls } from '@/mcp/config.ts';
import { connectionsPage, consentPage } from '@/mcp/consent.ts';
import { cronMiddleware } from '@/middlewares/cron.ts';
import { z } from '@/schemas/zod.ts';
import {
	createOAuthConsent,
	cleanExpiredOAuthState,
	decideOAuthConsent,
	exchangeOAuthToken,
	getOAuthClient,
	hashOAuthSecret,
	listOAuthConnections,
	OAuthError,
	registerOAuthClient,
	revokeOAuthConnection,
	revokeOAuthToken,
} from '@/services/oauth.ts';
import { getSessionByToken } from '@/services/session.ts';
import { AUDIT_ACTIONS, recordAuditLog } from '@/util/auditLogs.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';
import { getSiteName } from '@/util/settings.ts';

const boundedString = z.string().min(1).max(2_048);
const scopeSchema = z.string().max(2_048).default('files:read folders:read tags:read');
const authorizeSchema = z.object({
	response_type: z.literal('code'),
	client_id: boundedString,
	redirect_uri: z.url().max(2_048),
	resource: boundedString,
	scope: scopeSchema,
	state: z.string().max(2_048).optional(),
	code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
	code_challenge_method: z.literal('S256'),
});
const tokenSchema = z.discriminatedUnion('grant_type', [
	z.object({
		grant_type: z.literal('authorization_code'),
		client_id: boundedString,
		resource: boundedString,
		code: boundedString,
		redirect_uri: boundedString,
		code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
	}),
	z.object({
		grant_type: z.literal('refresh_token'),
		client_id: boundedString,
		resource: boundedString,
		refresh_token: boundedString,
		scope: z.string().max(2_048).optional(),
	}),
]);
const connectionNonceSchema = z.string().regex(/^[a-f0-9]{64}$/);
const revokeConnectionSchema = z.object({ id: boundedString, nonce: connectionNonceSchema });
const connectionsSchema = z.object({
	connections: z.array(
		z.object({
			id: boundedString,
			clientName: z.string(),
			scopes: z.array(z.string()),
			createdAt: z.number().int(),
			expiresAt: z.number().int(),
		}),
	),
	nonce: connectionNonceSchema,
});
const oauthErrorSchema = z.object({ error: z.string(), error_description: z.string().optional() });
const connectionErrorSchema = z.union([oauthErrorSchema, z.object({ message: z.string() })]);

function browserSession(request: FastifyRequest) {
	if (request.headers.authorization || request.headers['x-api-key'])
		throw new OAuthError('invalid_request', 'Use a browser session.', 401);
	const session = getSessionByToken(request.cookies[SESSION_COOKIE_NAME] ?? '');
	if (session?.impersonated_by)
		throw new OAuthError('access_denied', 'Return to your own account before connecting apps.', 403);
	return session;
}

function requireBrowserOrigin(request: FastifyRequest) {
	if (request.headers.origin && request.headers.origin !== oauthUrls().origin) {
		throw new OAuthError('access_denied', 'Origin not allowed.', 403);
	}
}

function audit(
	request: FastifyRequest,
	userId: number,
	action: typeof AUDIT_ACTIONS.OAUTH_CONNECTED | typeof AUDIT_ACTIONS.OAUTH_REVOKED,
	id: string,
) {
	recordAuditLog({
		action,
		actorAuthMethod: 'session',
		actorUserId: userId,
		targetType: 'oauth_connection',
		targetUuid: id,
		requestIp: request.ip,
		userAgent: request.headers['user-agent'],
	});
}

function connectionNonce(request: FastifyRequest) {
	return hashOAuthSecret(`connections:${request.cookies[SESSION_COOKIE_NAME]}`);
}

function revokeBrowserConnection(request: FastifyRequest) {
	requireBrowserOrigin(request);
	const session = browserSession(request);
	if (!session) throw new OAuthError('access_denied', 'Sign in again.', 401);
	const input = revokeConnectionSchema.parse(request.body);
	if (!timingSafeEqual(Buffer.from(input.nonce), Buffer.from(connectionNonce(request))))
		throw new OAuthError('access_denied', 'Invalid form token.', 403);
	if (revokeOAuthConnection(input.id, session.user_id))
		audit(request, session.user_id, AUDIT_ACTIONS.OAUTH_REVOKED, input.id);
}

function html(reply: FastifyReply, body: string, redirectUri?: string) {
	return reply
		.header(
			'content-security-policy',
			`default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${redirectUri ? ` ${new URL(redirectUri).origin}` : ''}; frame-ancestors 'none'; base-uri 'none'`,
		)
		.header('referrer-policy', 'same-origin')
		.header('x-frame-options', 'DENY')
		.type('text/html; charset=utf-8')
		.send(body);
}

const resourceMetadata = async () => ({
	resource: oauthUrls().resource,
	authorization_servers: [oauthUrls().issuer],
	scopes_supported: Object.keys(MCP_SCOPES),
	bearer_methods_supported: ['header'],
	resource_name: await getSiteName(),
});

const route: FastifyPluginAsync = async (app) => {
	oauthUrls();
	await app.register(cronMiddleware, {
		name: 'cleanExpiredOAuthState',
		pattern: '0 * * * *',
		run: async () => cleanExpiredOAuthState(),
	});
	await app.register(formbody);
	app.addHook('onRequest', async (_request, reply) => {
		reply.header('cache-control', 'no-store').header('pragma', 'no-cache');
	});
	// Fastify requires an error-handler callback.
	// eslint-disable-next-line promise/prefer-await-to-callbacks
	app.setErrorHandler((error: unknown, request, reply) => {
		if (error instanceof OAuthError)
			return reply.status(error.statusCode).send({ error: error.error, error_description: error.message });
		if (error instanceof z.ZodError)
			return reply
				.status(400)
				.send({ error: 'invalid_request', error_description: 'Invalid OAuth request parameters.' });
		if (
			error instanceof Error &&
			'statusCode' in error &&
			typeof error.statusCode === 'number' &&
			error.statusCode >= 400 &&
			error.statusCode < 500
		) {
			return reply.status(error.statusCode).send({ error: 'invalid_request', error_description: error.message });
		}
		request.log.error(error, 'OAuth request failed');
		return reply.status(500).send({ error: 'server_error' });
	});

	app.get('/.well-known/oauth-protected-resource', { schema: { hide: true } }, resourceMetadata);
	app.get('/.well-known/oauth-protected-resource/api/mcp', { schema: { hide: true } }, resourceMetadata);
	app.get('/.well-known/oauth-authorization-server', { schema: { hide: true } }, async () => ({
		issuer: oauthUrls().issuer,
		authorization_endpoint: oauthUrls().authorize,
		token_endpoint: oauthUrls().token,
		registration_endpoint: oauthUrls().register,
		revocation_endpoint: oauthUrls().revoke,
		response_types_supported: ['code'],
		grant_types_supported: ['authorization_code', 'refresh_token'],
		token_endpoint_auth_methods_supported: ['none'],
		revocation_endpoint_auth_methods_supported: ['none'],
		code_challenge_methods_supported: ['S256'],
		scopes_supported: Object.keys(MCP_SCOPES),
	}));

	app.post(
		'/api/oauth/register',
		{ bodyLimit: 16_384, config: { rateLimit: { max: 10, timeWindow: '1 hour' } }, schema: { hide: true } },
		async (request, reply) => {
			const input = z
				.object({
					client_name: z.string().trim().min(1).max(100).default('MCP client'),
					redirect_uris: z.array(z.url().max(2_048)).min(1).max(10),
					token_endpoint_auth_method: z.literal('none').default('none'),
					grant_types: z.array(z.enum(['authorization_code', 'refresh_token'])).optional(),
					response_types: z.array(z.literal('code')).optional(),
				})
				.parse(request.body);
			for (const uri of input.redirect_uris) {
				const url = new URL(uri);
				const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
				if (
					url.username ||
					url.password ||
					url.hash ||
					uri.includes('*') ||
					(url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
				) {
					throw new OAuthError(
						'invalid_redirect_uri',
						'Redirects require HTTPS or a loopback HTTP address, without fragments or wildcards.',
					);
				}
			}
			const client = registerOAuthClient({ name: input.client_name, redirectUris: input.redirect_uris });
			return reply.status(201).send({
				client_id: client.id,
				client_name: client.name,
				redirect_uris: client.redirect_uris,
				token_endpoint_auth_method: 'none',
				grant_types: ['authorization_code', 'refresh_token'],
				response_types: ['code'],
				client_id_issued_at: Math.floor(client.created_at / 1_000),
			});
		},
	);

	app.get('/api/oauth/authorize', { schema: { hide: true } }, async (request, reply) => {
		const input = authorizeSchema.parse(request.query);
		const client = getOAuthClient(input.client_id);
		if (!client || !client.redirect_uris.includes(input.redirect_uri))
			throw new OAuthError('invalid_request', 'Unknown client or redirect URI.');
		if (input.resource !== oauthUrls().resource) throw new OAuthError('invalid_target', 'Invalid resource.');
		const scopes = [...new Set(input.scope.split(/\s+/).filter(Boolean))];
		if (!scopes.length || scopes.some((scope) => !Object.hasOwn(MCP_SCOPES, scope)))
			throw new OAuthError('invalid_scope', 'Unknown or empty scope.');
		const session = browserSession(request);
		if (!session) {
			const query = new URL(request.url, oauthUrls().origin).search;
			const login = new URLSearchParams({ redirect_url: `/api/oauth/authorize${query}` });
			return reply.status(303).redirect(`/auth/login?${login}`);
		}
		const user = db.select({ username: users.username }).from(users).where(eq(users.id, session.user_id)).get();
		if (!user) throw new OAuthError('access_denied', 'Account not found.', 401);
		const nonce = createOAuthConsent({
			client_id: client.id,
			session_id: session.id,
			redirect_uri: input.redirect_uri,
			resource: input.resource,
			scopes,
			challenge: input.code_challenge,
			state: input.state ?? null,
		});
		return html(
			reply,
			consentPage({
				siteName: await getSiteName(),
				nonce,
				clientName: client.name,
				callback: input.redirect_uri,
				username: user.username,
				scopes,
			}),
			input.redirect_uri,
		);
	});

	app.post('/api/oauth/authorize', { bodyLimit: 16_384, schema: { hide: true } }, async (request, reply) => {
		requireBrowserOrigin(request);
		const session = browserSession(request);
		if (!session) throw new OAuthError('access_denied', 'Sign in again before approving access.', 401);
		const input = z
			.object({
				nonce: boundedString,
				decision: z.enum(['approve', 'deny']),
				scope: z.union([z.string(), z.array(z.string())]).optional(),
			})
			.parse(request.body);
		const result = decideOAuthConsent({
			nonce: input.nonce,
			sessionId: session.id,
			userId: session.user_id,
			approve: input.decision === 'approve',
			scopes: typeof input.scope === 'string' ? [input.scope] : (input.scope ?? []),
		});
		if (result.grantId) audit(request, session.user_id, AUDIT_ACTIONS.OAUTH_CONNECTED, result.grantId);
		return reply.status(303).redirect(result.redirect);
	});

	app.post('/api/oauth/token', { bodyLimit: 16_384, schema: { hide: true } }, async (request, reply) => {
		if (request.headers.authorization)
			throw new OAuthError('invalid_client', 'Only public PKCE clients are supported.', 401);
		const input = tokenSchema.parse(request.body);
		return reply.send(
			exchangeOAuthToken(
				input.grant_type === 'authorization_code'
					? {
							kind: 'code',
							clientId: input.client_id,
							resource: input.resource,
							code: input.code,
							redirectUri: input.redirect_uri,
							verifier: input.code_verifier,
						}
					: {
							kind: 'refresh',
							clientId: input.client_id,
							resource: input.resource,
							token: input.refresh_token,
							scope: input.scope,
						},
			),
		);
	});
	app.post('/api/oauth/revoke', { bodyLimit: 16_384, schema: { hide: true } }, async (request, reply) => {
		const input = z.object({ client_id: boundedString, token: boundedString }).parse(request.body);
		revokeOAuthToken({ token: input.token, clientId: input.client_id });
		return reply.send({});
	});

	app.get('/api/oauth/connections', { schema: { hide: true } }, async (request, reply) => {
		const session = browserSession(request);
		if (!session)
			return reply.status(401).send({ message: 'Sign in via POST /api/v1/auth/login and retry this request.' });
		return html(
			reply,
			connectionsPage(listOAuthConnections(session.user_id), connectionNonce(request), await getSiteName()),
		);
	});
	app.post('/api/oauth/connections/revoke', { bodyLimit: 4_096, schema: { hide: true } }, async (request, reply) => {
		revokeBrowserConnection(request);
		return reply.status(303).redirect('/api/oauth/connections');
	});

	app.get(
		'/api/v1/auth/connections',
		{
			schema: {
				response: { 200: connectionsSchema, 401: connectionErrorSchema, 403: connectionErrorSchema },
				tags: ['Auth'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const session = browserSession(request);
			if (!session) throw new OAuthError('access_denied', 'Sign in again.', 401);
			return reply.send({ connections: listOAuthConnections(session.user_id), nonce: connectionNonce(request) });
		},
	);
	app.post(
		'/api/v1/auth/connections/revoke',
		{
			bodyLimit: 4_096,
			schema: {
				body: revokeConnectionSchema,
				response: {
					204: { description: 'Connection revocation processed' },
					400: connectionErrorSchema,
					401: connectionErrorSchema,
					403: connectionErrorSchema,
				},
				tags: ['Auth'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			revokeBrowserConnection(request);
			return reply.status(204).send();
		},
	);
};

export default route;
