import type { FastifyReply, FastifyRequest } from 'fastify';
import { oauthUrls } from '@/mcp/config.ts';
import { authenticateOAuthToken } from '@/services/oauth.ts';
import { SESSION_COOKIE_NAME, ADMIN_SESSION_COOKIE_NAME } from '@/util/cookie.ts';

export function oauthRequestGrant(request: FastifyRequest) {
	const token = /^Bearer (?<token>[A-Za-z0-9_-]{43})$/i.exec(request.headers.authorization ?? '')?.groups?.token;
	if (
		!token ||
		request.headers['x-api-key'] ||
		request.cookies[SESSION_COOKIE_NAME] ||
		request.cookies[ADMIN_SESSION_COOKIE_NAME]
	)
		return undefined;
	return authenticateOAuthToken(token);
}

export function oauthChallenge(reply: FastifyReply, scopes: readonly string[] = []) {
	return reply
		.header('cache-control', 'no-store')
		.header(
			'WWW-Authenticate',
			`Bearer resource_metadata="${oauthUrls().metadata}"${scopes.length ? `, error="insufficient_scope", error_description="Authorize the required scopes to use this operation.", scope="${scopes.join(' ')}"` : ''}`,
		)
		.status(scopes.length ? 403 : 401)
		.send({ message: scopes.length ? 'Insufficient OAuth scope' : 'OAuth authentication required' });
}
