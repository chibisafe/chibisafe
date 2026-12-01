import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { sessions, users } from '@/db/schema/users.ts';

export const oauthClients = sqliteTable('oauth_clients', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	redirect_uris: text('redirect_uris', { mode: 'json' }).$type<string[]>().notNull(),
	created_at: integer('created_at').notNull(),
});

export const oauthConsents = sqliteTable('oauth_consents', {
	hash: text('hash').primaryKey(),
	client_id: text('client_id')
		.notNull()
		.references(() => oauthClients.id, { onDelete: 'cascade' }),
	session_id: integer('session_id')
		.notNull()
		.references(() => sessions.id, { onDelete: 'cascade' }),
	redirect_uri: text('redirect_uri').notNull(),
	resource: text('resource').notNull(),
	scopes: text('scopes', { mode: 'json' }).$type<string[]>().notNull(),
	challenge: text('challenge').notNull(),
	state: text('state'),
	expires_at: integer('expires_at').notNull(),
});

export const oauthGrants = sqliteTable(
	'oauth_grants',
	{
		id: text('id').primaryKey(),
		client_id: text('client_id')
			.notNull()
			.references(() => oauthClients.id, { onDelete: 'cascade' }),
		user_id: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		session_id: integer('session_id')
			.notNull()
			.references(() => sessions.id, { onDelete: 'cascade' }),
		resource: text('resource').notNull(),
		scopes: text('scopes', { mode: 'json' }).$type<string[]>().notNull(),
		created_at: integer('created_at').notNull(),
		expires_at: integer('expires_at').notNull(),
		revoked_at: integer('revoked_at'),
	},
	(table) => [index('oauth_grants_user_idx').on(table.user_id)],
);

export const oauthCodes = sqliteTable('oauth_codes', {
	hash: text('hash').primaryKey(),
	grant_id: text('grant_id')
		.notNull()
		.references(() => oauthGrants.id, { onDelete: 'cascade' }),
	redirect_uri: text('redirect_uri').notNull(),
	challenge: text('challenge').notNull(),
	expires_at: integer('expires_at').notNull(),
	used_at: integer('used_at'),
});

export const oauthTokens = sqliteTable(
	'oauth_tokens',
	{
		hash: text('hash').primaryKey(),
		grant_id: text('grant_id')
			.notNull()
			.references(() => oauthGrants.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: ['access', 'refresh'] }).notNull(),
		scopes: text('scopes', { mode: 'json' }).$type<string[]>().notNull(),
		expires_at: integer('expires_at').notNull(),
		used_at: integer('used_at'),
	},
	(table) => [index('oauth_tokens_grant_idx').on(table.grant_id)],
);
