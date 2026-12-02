import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';

import { oauthChallenge, oauthRequestGrant } from '@/mcp/authorization.ts';
import { findMcpOperation } from '@/mcp/catalogue.ts';
import { getApiKeyRecord } from '@/services/apiKey.ts';
import { getSessionByToken, rotateSessionToken, shouldRotateSession } from '@/services/session.ts';
import {
	applyApiKeyScope,
	extractApiKeyScope,
	getApiKeyHeader,
	getUserAuthorization,
	type AuthMethod,
} from '@/util/authz.ts';
import { SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS } from '@/util/cookie.ts';
import { EMPTY_PERMISSIONS } from '@/util/responseMappers.ts';

declare module 'fastify' {
	interface FastifyRequest {
		oauth?: { id: string; clientId: string; scopes: string[] } | undefined;
		authMethod?: AuthMethod | undefined;
		apiKey?:
			| {
					id: number;
					metadata: Record<string, unknown> | null;
					name: string | null;
					scope: readonly (keyof typeof EMPTY_PERMISSIONS)[] | null;
			  }
			| undefined;
		permissions?: typeof EMPTY_PERMISSIONS | undefined;
		userId?: number | undefined;
		sessionId?: number | undefined;
		sessionToken?: string | undefined;
		impersonatedBy?: number | undefined;
		sessionCreatedAt?: Date | undefined;
	}
}

const middleware: FastifyPluginAsync<{ readonly passThrough?: boolean }> = async (app, { passThrough = false }) => {
	app.decorateRequest('userId', undefined);
	app.decorateRequest('oauth', undefined);
	app.decorateRequest('sessionId', undefined);
	app.decorateRequest('sessionToken', undefined);
	app.decorateRequest('authMethod', undefined);
	app.decorateRequest('apiKey', undefined);
	app.decorateRequest('permissions', undefined);
	app.decorateRequest('impersonatedBy', undefined);
	app.decorateRequest('sessionCreatedAt', undefined);

	app.addHook('preHandler', async (request, reply) => {
		if (request.headers.authorization) {
			const grant = oauthRequestGrant(request);
			const operation = findMcpOperation(request.method, request.routeOptions.url ?? '', request.body);
			if (!grant || !operation) return oauthChallenge(reply);
			if (operation.scopes.some((scope) => !grant.scopes.includes(scope)))
				return oauthChallenge(reply, operation.scopes);
			request.userId = grant.user_id;
			request.authMethod = 'oauth';
			request.permissions = getUserAuthorization(grant.user_id).permissions;
			request.oauth = { id: grant.id, clientId: grant.client_id, scopes: grant.scopes };
			return;
		}
		const presentedApiKey = getApiKeyHeader(request.headers);
		const token = request.cookies[SESSION_COOKIE_NAME];
		const session = token ? getSessionByToken(token) : null;
		const apiKey = presentedApiKey ? getApiKeyRecord(presentedApiKey) : null;

		request.userId = undefined;
		request.sessionId = undefined;
		request.sessionToken = undefined;
		request.authMethod = 'anonymous';
		request.apiKey = undefined;
		request.permissions = EMPTY_PERMISSIONS;
		request.impersonatedBy = undefined;
		request.sessionCreatedAt = undefined;

		if (presentedApiKey && !apiKey) {
			return reply.status(401).send({ message: 'Unauthorized' });
		}

		if (apiKey && session && apiKey.user_id !== session.user_id) {
			return reply.status(401).send({ message: 'Unauthorized' });
		}

		const resolvedUserId = apiKey?.user_id ?? session?.user_id;

		const expectedUser = request.headers['x-files-user'];
		const accountChanged =
			expectedUser === 'anonymous' ? resolvedUserId !== undefined : expectedUser && expectedUser !== session?.user_uuid;
		if (accountChanged) {
			return reply
				.header('X-Files-Account-Changed', 'true')
				.status(409)
				.send({ message: 'Your account changed in another tab. Reload to continue.' });
		}

		if (!resolvedUserId) {
			if (!passThrough) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			return;
		}

		request.userId = resolvedUserId;

		const authorization = getUserAuthorization(resolvedUserId);
		request.permissions = authorization.permissions;

		if (apiKey) {
			const scope = extractApiKeyScope(apiKey.permissions);
			request.authMethod = 'api_key';
			request.apiKey = {
				id: apiKey.id,
				name: apiKey.name,
				scope,
				metadata: apiKey.metadata,
			};
			request.permissions = applyApiKeyScope(request.permissions, scope);
			return;
		}

		request.authMethod = 'session';
		request.sessionToken = token;
		request.sessionId = session?.id;
		request.impersonatedBy = session?.impersonated_by ?? undefined;
		request.sessionCreatedAt = session?.created_at ?? undefined;

		// Sliding window token rotation
		if (session && shouldRotateSession(session)) {
			const rotated = rotateSessionToken(session.id);
			request.sessionToken = rotated.token;
			reply.setCookie(SESSION_COOKIE_NAME, rotated.token, SESSION_COOKIE_OPTIONS);
		}
	});
};

export const authMiddleware = fp(middleware);
