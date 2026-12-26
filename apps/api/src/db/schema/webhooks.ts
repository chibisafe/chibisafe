import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const webhookEvents = [
	'file.uploaded',
	'file.processing_failed',
	'file.deleted',
	'file.quarantined',
	'user.signed_up',
	'upload.failed',
	'storage.threshold_reached',
] as const;
export type WebhookEvent = (typeof webhookEvents)[number];
export const providers = [
	'json',
	'discord',
	'ntfy',
	'telegram',
	'slack',
	'mattermost',
	'gotify',
	'apprise',
	'pushover',
	'matrix',
	'signal',
] as const;
export const detailKeys = ['filename', 'username', 'link', 'thumbnail'] as const;
export type Detail = (typeof detailKeys)[number];
export type DestinationOptions = { token?: string; recipient?: string; sender?: string; topic?: string };
export const webhooks = sqliteTable('webhooks', {
	id: text().primaryKey(),
	name: text().notNull(),
	kind: text({ enum: providers }).notNull(),
	url: text().notNull(),
	secret: text(),
	options: text({ mode: 'json' }).$type<DestinationOptions>(),
	template: text({ mode: 'json' }).$type<{ title?: string; body?: string; color?: string; payload?: unknown }>(),
	details: text({ mode: 'json' }).$type<Detail[]>(),
	events: text({ mode: 'json' }).$type<WebhookEvent[]>().notNull(),
	enabled: integer({ mode: 'boolean' }).notNull(),
});
export const deliveries = sqliteTable(
	'webhook_deliveries',
	{
		id: text().primaryKey(),
		hookId: text('hook_id')
			.notNull()
			.references(() => webhooks.id, { onDelete: 'cascade' }),
		eventId: text('event_id').notNull(),
		event: text({ enum: [...webhookEvents, 'webhook.test'] }).notNull(),
		target: text().notNull(),
		context: text({ mode: 'json' }).$type<Partial<Record<Detail, string>>>(),
		created: integer().notNull(),
		attempts: integer().notNull().default(0),
		due: integer(),
		status: integer(),
	},
	(table) => [index('delivery_due').on(table.due), index('delivery_history').on(table.hookId, table.created)],
);
