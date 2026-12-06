import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, conflictSchema, internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { uploadStoragePatchSchema, uploadStorageResponseSchema } from '@/schemas/uploadStorage.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { applyPrivateNoStoreHeaders } from '@/util/cache.ts';
import { getUploadStorageSettings, patchUploadStorageSettings } from '@/util/uploadStorageSettings.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.get(
		'/api/v1/settings/upload-storage',
		{
			schema: {
				summary: 'Get upload storage settings',
				response: { 200: uploadStorageResponseSchema, 401: unauthorizedSchema, 500: internalServerErrorSchema },
				tags: ['Settings'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			if (!request.permissions?.canManageSettings) return reply.status(401).send({ message: 'Unauthorized' });
			applyPrivateNoStoreHeaders(reply);
			const {
				configuration: { mode, s3 },
				source,
			} = getUploadStorageSettings();
			if (!s3) return reply.send({ mode, source, s3: null });
			const { credentials, ...connection } = s3;
			return reply.send({ mode, source, s3: { ...connection, credentialSource: credentials ? 'api' : 'aws' } });
		},
	);

	app.patch(
		'/api/v1/settings/upload-storage',
		{
			schema: {
				summary: 'Update upload storage settings',
				body: uploadStoragePatchSchema,
				response: {
					204: { description: 'Upload storage settings updated' },
					400: badRequestSchema,
					401: unauthorizedSchema,
					409: conflictSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Settings'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			if (!request.permissions?.canManageSettings) return reply.status(401).send({ message: 'Unauthorized' });
			applyPrivateNoStoreHeaders(reply);
			if (!Object.keys(request.body).length) return reply.status(204).send();
			const update = patchUploadStorageSettings(request.body);
			if (update.status !== 204) return reply.status(update.status).send({ message: update.message });
			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.SETTINGS_UPDATED,
				targetType: 'setting',
				metadata: {
					setting: 'uploadStorage',
					mode: update.mode,
					bucket: update.bucket,
					storeThumbnails: update.storeThumbnails,
					credentialsUpdated: update.credentialsUpdated,
				},
			});
			return reply.status(204).send();
		},
	);
};

export default route;
