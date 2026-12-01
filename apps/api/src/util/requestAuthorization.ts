import type { FastifyRequest } from 'fastify';
import { oauthRequestGrant } from '@/mcp/authorization.ts';
import { findMcpOperation } from '@/mcp/catalogue.ts';
import { getApiKeyRecord } from '@/services/apiKey.ts';
import { getSessionByToken } from '@/services/session.ts';
import { applyApiKeyScope, extractApiKeyScope, getApiKeyHeader, getUserAuthorization } from '@/util/authz.ts';

export function currentRequestPermissions(request: FastifyRequest) {
	if (request.authMethod === 'oauth') {
		const grant = oauthRequestGrant(request);
		const operation = findMcpOperation(request.method, request.routeOptions.url ?? '', request.body);
		if (grant && grant.user_id === request.userId && operation?.scopes.every((scope) => grant.scopes.includes(scope))) {
			return getUserAuthorization(grant.user_id).permissions;
		}
	}
	if (request.authMethod === 'session' && request.sessionToken) {
		const session = getSessionByToken(request.sessionToken);
		if (session && session.user_id === request.userId) return getUserAuthorization(session.user_id).permissions;
	}
	if (request.authMethod === 'api_key') {
		const token = getApiKeyHeader(request.headers);
		const key = token ? getApiKeyRecord(token) : null;
		if (key && key.user_id === request.userId) {
			return applyApiKeyScope(getUserAuthorization(key.user_id).permissions, extractApiKeyScope(key.permissions));
		}
	}
	return undefined;
}
