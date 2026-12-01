import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { apiKeys } from '@/db/schema/apiKeys.ts';
import { users } from '@/db/schema/users.ts';

export const auditLogs = sqliteTable(
	'audit_logs',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		uuid: text('uuid').notNull().unique(),
		action: text('action').notNull(),
		actor_auth_method: text('actor_auth_method').notNull(),
		actor_user_id: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
		actor_api_key_id: integer('actor_api_key_id').references(() => apiKeys.id, { onDelete: 'set null' }),
		target_type: text('target_type'),
		target_uuid: text('target_uuid'),
		metadata: text('metadata'),
		request_ip: text('request_ip'),
		user_agent: text('user_agent'),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
	},
	(table) => [
		index('audit_logs_idx_action').on(table.action),
		index('audit_logs_idx_actor_user_id').on(table.actor_user_id),
		index('audit_logs_idx_actor_api_key_id').on(table.actor_api_key_id),
		index('audit_logs_idx_target_type').on(table.target_type),
		index('audit_logs_idx_created_at').on(table.created_at),
	],
);
