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
export const webhooks = sqliteTable('webhooks', {
	id: text().primaryKey(),
	name: text().notNull(),
	kind: text({ enum: ['json', 'discord', 'ntfy'] }).notNull(),
	url: text().notNull(),
	secret: text(),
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
		created: integer().notNull(),
		attempts: integer().notNull().default(0),
		due: integer(),
		status: integer(),
	},
	(table) => [index('delivery_due').on(table.due), index('delivery_history').on(table.hookId, table.created)],
);
