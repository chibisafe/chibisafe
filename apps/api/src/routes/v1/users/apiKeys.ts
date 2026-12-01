import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { authMiddleware } from '@/middlewares/auth.ts';
import {
	apiKeysGetResponseSchema,
	myApiKeyParamsSchema,
	myApiKeyPatchBodySchema,
	myApiKeyPatchResponseSchema,
	myApiKeyPostBodySchema,
	myApiKeyPostResponseSchema,
	noContentResponseSchema,
} from '@/schemas/apiKeys.ts';
import { badRequestSchema, internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { paginationQuerySchema } from '@/schemas/query.ts';
import { createApiKey, deleteApiKey, listApiKeys, updateApiKey } from '@/services/apiKey.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { extractApiKeyScope, toApiKeyPermissions } from '@/util/authz.ts';
import { applyPrivateNoStoreHeaders } from '@/util/cache.ts';

const mapApiKey = (apiKey: {
	readonly created_at: Date;
	readonly enabled: boolean | null;
	readonly expires_at: Date | null;
	readonly uuid: string;
	readonly metadata: string | null;
	readonly name: string | null;
	readonly permissions: string | null;
	readonly prefix: string | null;
	readonly start: string | null;
	readonly updated_at: Date;
}) => ({
	id: apiKey.uuid,
	name: apiKey.name,
	start: apiKey.start,
	prefix: apiKey.prefix,
	enabled: Boolean(apiKey.enabled),
	expiresAt: apiKey.expires_at,
	createdAt: apiKey.created_at,
	updatedAt: apiKey.updated_at,
	scope: extractApiKeyScope(apiKey.permissions) ?? [],
	inheritsPermissions: extractApiKeyScope(apiKey.permissions) === null,
	metadata: apiKey.metadata ? (JSON.parse(apiKey.metadata) as Record<string, unknown>) : null,
});

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.addHook('onRequest', async (_request, reply) => {
		applyPrivateNoStoreHeaders(reply);
	});

	app.get(
		'/api/v1/users/me/api-keys',
		{
			schema: {
				querystring: paginationQuerySchema,
				response: {
					200: apiKeysGetResponseSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Users'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			if (request.authMethod !== 'session' || request.impersonatedBy) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const { limit = 50, offset = 0 } = request.query;
			const response = listApiKeys(request.userId!, limit, offset);

			return reply.send({
				count: response.total,
				results: response.apiKeys.map(mapApiKey),
			});
		},
	);

	app.post(
		'/api/v1/users/me/api-keys',
		{
			schema: {
				body: myApiKeyPostBodySchema,
				response: {
					200: myApiKeyPostResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Users'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			if (request.authMethod !== 'session' || request.impersonatedBy) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const permissions = toApiKeyPermissions(request.body.scope);
			const createdApiKey = createApiKey(request.userId!, {
				expiresIn: request.body.expiresIn ?? null,
				metadata: request.body.metadata,
				name: request.body.name,
				permissions: permissions ? JSON.stringify(permissions) : undefined,
			});

			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.API_KEY_CREATED,
				metadata: { scope: request.body.scope ?? null },
				targetType: 'api_key',
				targetUuid: createdApiKey.uuid,
			});

			return reply.send({ ...mapApiKey(createdApiKey), key: createdApiKey.plainText });
		},
	);

	app.patch(
		'/api/v1/users/me/api-keys/:keyId',
		{
			schema: {
				params: myApiKeyParamsSchema,
				body: myApiKeyPatchBodySchema,
				response: {
					200: myApiKeyPatchResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: badRequestSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Users'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			if (request.authMethod !== 'session' || request.impersonatedBy) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const permissions =
				request.body.scope === undefined ? undefined : (toApiKeyPermissions(request.body.scope) ?? null);
			const updatedApiKey = updateApiKey(request.params.keyId, request.userId!, {
				name: request.body.name,
				enabled: request.body.enabled,
				expiresIn: request.body.expiresIn,
				metadata: request.body.metadata,
				permissions: permissions === undefined ? undefined : permissions ? JSON.stringify(permissions) : null,
			});

			if (!updatedApiKey) {
				return reply.status(404).send({ message: 'API key not found' });
			}

			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.API_KEY_UPDATED,
				metadata: { scope: request.body.scope ?? null },
				targetType: 'api_key',
				targetUuid: updatedApiKey.uuid,
			});

			return reply.send(mapApiKey(updatedApiKey));
		},
	);

	app.delete(
		'/api/v1/users/me/api-keys/:keyId',
		{
			schema: {
				params: myApiKeyParamsSchema,
				response: {
					204: noContentResponseSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Users'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			if (request.authMethod !== 'session' || request.impersonatedBy) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			deleteApiKey(request.params.keyId, request.userId!);

			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.API_KEY_DELETED,
				targetType: 'api_key',
				targetUuid: request.params.keyId,
			});

			return reply.status(204).send();
		},
	);
};

export default route;
