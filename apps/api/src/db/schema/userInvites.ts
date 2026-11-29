import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { AppPermissions } from '@/util/authz.ts';
import { users } from './users.ts';

export const userInvites = sqliteTable(
	'user_invites',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		user_id: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
		invitee_id: integer('invitee_id').references(() => users.id, { onDelete: 'set null' }),
		uuid: text('uuid').notNull().unique(),
		issuer_grant: text('issuer_grant', { mode: 'json' }).$type<
			{ system: true } | { permissions: AppPermissions; apiKeyId?: number; oauthGrantId?: string }
		>(),
		token_hash: text('token_hash').notNull().unique(),
		redeemed_at: integer('redeemed_at', { mode: 'timestamp_ms' }),
		revoked_at: integer('revoked_at', { mode: 'timestamp_ms' }),
		expires_at: integer('expires_at', { mode: 'timestamp_ms' }),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
		updated_at: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql<number>`0`)
			.$onUpdate(() => new Date()),
	},
	(table) => [
		index('user_invites_idx_user_id').on(table.user_id),
		index('user_invites_idx_invitee_id').on(table.invitee_id),
	],
);
