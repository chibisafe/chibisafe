import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
import { files } from '@/db/schema/files.ts';
import { users } from '@/db/schema/users.ts';

export const folders = sqliteTable(
	'folders',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		user_id: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
		uuid: text('uuid').notNull().unique(),
		name: text('name').notNull(),
		description: text('description'),
		is_nsfw: integer('is_nsfw', { mode: 'boolean' }).notNull().default(false),
		zipped_at: integer('zipped_at', { mode: 'timestamp_ms' }),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
		updated_at: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql<number>`0`)
			.$onUpdate(() => new Date()),
	},
	(table) => [unique('folders_unique_user_name').on(table.user_id, table.name)],
);

export const filesToFolders = sqliteTable(
	'files_to_folders',
	{
		file_id: integer('file_id')
			.notNull()
			.references(() => files.id, { onDelete: 'cascade' }),
		folder_id: integer('folder_id')
			.notNull()
			.references(() => folders.id, { onDelete: 'cascade' }),
	},
	(table) => [
		index('files_to_folders_idx_folder_id').on(table.folder_id),
		unique('files_to_folders_unique_file_id_folder_id').on(table.file_id, table.folder_id),
	],
);

export const usersToFolders = sqliteTable(
	'users_to_folders',
	{
		user_id: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		folder_id: integer('folder_id')
			.notNull()
			.references(() => folders.id, { onDelete: 'cascade' }),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
		updated_at: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql<number>`0`)
			.$onUpdate(() => new Date()),
	},
	(table) => [
		index('users_to_folders_idx_user_created_at').on(table.user_id, table.created_at),
		index('users_to_folders_idx_folder_id').on(table.folder_id),
		unique('users_to_folders_unique_user_id_folder_id').on(table.user_id, table.folder_id),
	],
);

export const folderShare = sqliteTable(
	'folder_share',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		folder_id: integer('folder_id')
			.notNull()
			.references(() => folders.id, { onDelete: 'cascade' }),
		uuid: text('uuid').notNull().unique(),
		identifier: text('identifier').notNull().unique(),
		expires_at: integer('expires_at', { mode: 'timestamp_ms' }),
		allow_zip_download: integer('allow_zip_download', { mode: 'boolean' }).notNull().default(false),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
		updated_at: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql<number>`0`)
			.$onUpdate(() => new Date()),
	},
	(table) => [index('folder_share_idx_folder_id').on(table.folder_id)],
);
