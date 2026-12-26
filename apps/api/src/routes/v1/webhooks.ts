import { randomBytes } from 'node:crypto';
import { and, desc, eq, isNull, notBetween } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { webhookDb as db } from '@/db/db.ts';
import { deliveries, detailKeys, providers, webhookEvents, webhooks } from '@/db/schema/webhooks.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, forbiddenSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { strictObject, z } from '@/schemas/zod.ts';
import { destination } from '@/services/notificationDestination.ts';
import { ADMIN_APP_ROLE_NAME } from '@/services/role.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { getUserAuthorization } from '@/util/authz.ts';
import { notificationTemplate } from '@/util/notificationTemplate.ts';

const settings = {
	name: z.string().trim().min(1).max(80),
	events: z
		.array(z.enum(webhookEvents))
		.refine((events) => events.length > 0 && new Set(events).size === events.length),
	enabled: z.boolean(),
	template: notificationTemplate.nullable().optional(),
	details: z.array(z.enum(detailKeys)).optional(),
};
const kind = z.enum(providers);
const field = z
	.string()
	.trim()
	.min(1)
	.max(2_048)
	.regex(/^[!-~]+$/)
	.optional();
const optionsSchema = strictObject({ token: field, recipient: field, sender: field, topic: field });
const params = strictObject({ id: z.ulid() });
const errors = { 400: badRequestSchema, 401: unauthorizedSchema, 403: forbiddenSchema, 404: notFoundSchema };
const tags = ['Webhooks'];
const response = { 200: strictObject({ ok: z.boolean() }), ...errors };
const base = '/api/v1/admin/webhooks';
const history = strictObject({
	id: z.string(),
	event: z.string(),
	created: z.number(),
	attempts: z.number(),
	status: z.number().nullable(),
	due: z.number().nullable(),
});

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.addHook('preHandler', async (request, reply) => {
		reply.header('Cache-Control', 'no-store');
		if (
			request.authMethod !== 'session' ||
			request.impersonatedBy ||
			!request.permissions?.canManageSettings ||
			!getUserAuthorization(request.userId!).roles.some((role) => role.name === ADMIN_APP_ROLE_NAME)
		) {
			return reply.code(403).send({ message: 'Administrator session required.' });
		}
	});
	app.get(
		base,
		{
			schema: {
				tags,
				response: {
					200: z.array(
						strictObject({ ...settings, id: z.string(), kind, host: z.string(), history: z.array(history) }),
					),
					...errors,
				},
			},
		},
		async () =>
			db
				.select()
				.from(webhooks)
				.all()
				.map(({ id, name, kind, url, events, enabled, details, template }) => ({
					id,
					name,
					kind,
					host: new URL(url).host,
					details: details ?? [],
					template,
					events,
					enabled,
					history: db
						.select({
							id: deliveries.id,
							event: deliveries.event,
							created: deliveries.created,
							attempts: deliveries.attempts,
							status: deliveries.status,
							due: deliveries.due,
						})
						.from(deliveries)
						.where(eq(deliveries.hookId, id))
						.orderBy(desc(deliveries.created))
						.limit(20)
						.all(),
				})),
	);
	app.post(
		base,
		{
			schema: {
				tags,
				body: strictObject({
					...settings,
					kind,
					url: z.string().trim().max(2_048).url().optional(),
					options: optionsSchema.optional(),
				}),
				response: { 201: strictObject({ id: z.string(), secret: z.string().nullable() }), ...errors },
			},
		},
		async (request, reply) => {
			if (request.body.template?.payload !== undefined && request.body.kind !== 'json')
				return reply.code(400).send({ message: 'Custom payloads require a generic JSON webhook.' });
			const { token, recipient, sender, topic } = request.body.options ?? {};
			const options = {
				...(token && { token }),
				...(recipient && { recipient }),
				...(sender && { sender }),
				...(topic && { topic }),
			};
			const url = destination(request.body.kind, request.body.url, options);
			if (!url)
				return reply.code(400).send({
					message: 'Check the destination fields. Use public HTTPS on port 443 or an explicitly trusted origin.',
				});
			const id = ulid();
			const secret = request.body.kind === 'json' ? randomBytes(32).toString('hex') : null;
			db.insert(webhooks)
				.values({ ...request.body, url: url.href, options, id, secret })
				.run();
			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.SETTINGS_UPDATED,
				targetType: 'setting',
				targetUuid: id,
				metadata: { webhook: 'created' },
			});
			return reply.code(201).send({ id, secret });
		},
	);
	app.put(
		base + '/:id',
		{ schema: { tags, params, body: strictObject(settings), response } },
		async (request, reply) => {
			const { id } = request.params;
			if (request.body.template?.payload !== undefined) {
				const hook = db.select({ kind: webhooks.kind }).from(webhooks).where(eq(webhooks.id, id)).get();
				if (hook && hook.kind !== 'json')
					return reply.code(400).send({ message: 'Custom payloads require a generic JSON webhook.' });
			}
			if (!db.update(webhooks).set(request.body).where(eq(webhooks.id, id)).run().changes)
				return reply.code(404).send({ message: 'Webhook not found.' });
			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.SETTINGS_UPDATED,
				targetType: 'setting',
				targetUuid: id,
				metadata: { webhook: 'updated' },
			});
			return reply.send({ ok: true });
		},
	);
	app.delete(base + '/:id', { schema: { tags, params, response } }, async (request, reply) => {
		const { id } = request.params;
		if (!db.delete(webhooks).where(eq(webhooks.id, id)).run().changes)
			return reply.code(404).send({ message: 'Webhook not found.' });
		recordAuditLogFromRequest(request, {
			action: AUDIT_ACTIONS.SETTINGS_UPDATED,
			targetType: 'setting',
			targetUuid: id,
			metadata: { webhook: 'deleted' },
		});
		return reply.send({ ok: true });
	});
	app.post(base + '/:id/test', { schema: { tags, params, response } }, async (request, reply) => {
		const { id } = request.params;
		if (
			!db
				.select()
				.from(webhooks)
				.where(and(eq(webhooks.id, id), eq(webhooks.enabled, true)))
				.get()
		)
			return reply.code(404).send({ message: 'Enabled webhook not found.' });
		const created = Date.now();
		db.insert(deliveries)
			.values({
				id: ulid(),
				hookId: id,
				eventId: ulid(),
				event: 'webhook.test',
				target: 'Chibisafe test notification',
				created,
				due: created,
			})
			.run();
		return reply.send({ ok: true });
	});
	app.post(
		base + '/:id/retry/:delivery',
		{ schema: { tags, params: params.extend({ delivery: z.ulid() }), response } },
		async (request, reply) => {
			const { id, delivery } = request.params;
			if (
				!db
					.select()
					.from(webhooks)
					.where(and(eq(webhooks.id, id), eq(webhooks.enabled, true)))
					.get()
			)
				return reply.code(404).send({ message: 'Enabled webhook not found.' });
			const updated = db
				.update(deliveries)
				.set({ attempts: 0, status: null, due: Date.now() })
				.where(
					and(
						eq(deliveries.id, delivery),
						eq(deliveries.hookId, id),
						isNull(deliveries.due),
						notBetween(deliveries.status, 200, 299),
					),
				)
				.run();
			if (!updated.changes) return reply.code(404).send({ message: 'Failed delivery not found.' });
			return reply.send({ ok: true });
		},
	);
};
export default route;
