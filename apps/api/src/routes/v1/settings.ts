import { inArray, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { settings } from '@/db/schema/settings.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import {
	applySettingsDefaults,
	DEFAULT_SETTINGS,
	publicSettingsSchema,
	settingsGetResponseSchema,
	settingsPatchBodySchema,
	type SettingKey,
} from '@/schemas/settings.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import {
	bumpRevision,
	createResponseCacheKey,
	getRevisionToken,
	getSettingsRevisionKey,
	getViewerScope,
	sendCachedJsonResponse,
} from '@/util/cache.ts';

const globalSettingsRevisionKey = 'settings:global';
const allSettingKeys = Object.keys(DEFAULT_SETTINGS);
const publicSettingKeys = Object.entries(DEFAULT_SETTINGS)
	.filter(([, setting]) => setting.public)
	.map(([key]) => key);

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware, { passThrough: true });

	app.get(
		'/api/v1/settings',
		{
			schema: {
				response: {
					200: settingsGetResponseSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Settings'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { permissions, userId } = request;
			const cacheKey = createResponseCacheKey({
				scope: getViewerScope(userId),
				route: '/api/v1/settings',
				query: { canManageSettings: Boolean(permissions?.canManageSettings) },
				revisions: await getRevisionToken(globalSettingsRevisionKey, getSettingsRevisionKey(userId)),
			});

			return sendCachedJsonResponse({
				audience: 'private',
				cacheKey,
				reply,
				request,
				logger: request.log,
				load: () => {
					const dbSettings = db
						.select({ key: settings.key, value: settings.value })
						.from(settings)
						.where(inArray(settings.key, permissions?.canManageSettings ? allSettingKeys : publicSettingKeys))
						.all();

					const formattedSettings = dbSettings.reduce<Record<string, unknown>>((acc, { key, value }) => {
						acc[key] = value;
						return acc;
					}, {});

					const defaultedSettings = applySettingsDefaults(formattedSettings);
					if (permissions?.canManageSettings) {
						return settingsGetResponseSchema.parse(defaultedSettings);
					}

					return publicSettingsSchema.parse(
						Object.fromEntries(Object.entries(defaultedSettings).filter(([key]) => publicSettingKeys.includes(key))),
					);
				},
			});
		},
	);

	app.patch(
		'/api/v1/settings',
		{
			schema: {
				body: settingsPatchBodySchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Settings'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { permissions } = request;

			if (!permissions?.canManageSettings) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const settingKeys = Object.keys(request.body) as SettingKey[];
			if (!settingKeys.length) {
				return reply.status(204).send();
			}

			const defaultedSettings = applySettingsDefaults(request.body);

			db.insert(settings)
				.values(
					settingKeys.map((key) => ({
						key,
						value: {
							type: defaultedSettings[key].type,
							value: defaultedSettings[key].value,
						},
						public: defaultedSettings[key].public,
					})),
				)
				.onConflictDoUpdate({
					target: settings.key,
					set: {
						value: sql.raw(`excluded.${settings.value.name}`),
						public: sql.raw(`excluded.${settings.public.name}`),
					},
				})
				.run();

			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.SETTINGS_UPDATED,
				metadata: request.body,
				targetType: 'setting',
			});
			await bumpRevision(globalSettingsRevisionKey, getSettingsRevisionKey(request.userId));

			return reply.status(204).send();
		},
	);
};

export default route;
