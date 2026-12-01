import { sql } from 'drizzle-orm';
import { type AnySQLiteColumn, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable(
	'users',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		uuid: text('uuid').notNull().unique(),
		username: text('username').notNull().unique(),
		password: text('password').notNull(),
		banned: integer('banned', { mode: 'boolean' }).default(false),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
		updated_at: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql<number>`0`)
			.$onUpdate(() => new Date()),
	},
	(table) => [index('users_idx_created_at').on(table.created_at)],
);

export const sessions = sqliteTable(
	'sessions',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		user_id: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		token: text('token').notNull().unique(),
		expires_at: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
		ip_address: text('ip_address'),
		user_agent: text('user_agent'),
		impersonated_by: integer('impersonated_by'),
		parent_session_id: integer('parent_session_id').references((): AnySQLiteColumn => sessions.id, {
			onDelete: 'cascade',
		}),
		last_rotated_at: integer('last_rotated_at', { mode: 'timestamp_ms' }),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
		updated_at: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql<number>`0`)
			.$onUpdate(() => new Date()),
	},
	(table) => [index('sessions_idx_user_id').on(table.user_id)],
);
