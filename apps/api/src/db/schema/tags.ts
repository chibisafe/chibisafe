import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
import { files } from '@/db/schema/files.ts';
import { users } from '@/db/schema/users.ts';

export const tags = sqliteTable(
	'tags',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		user_id: integer('user_id').references(() => users.id),
		uuid: text('uuid').notNull().unique(),
		name: text('name').notNull(),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
		updated_at: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql<number>`0`)
			.$onUpdate(() => new Date()),
	},
	(table) => [index('tags_idx_user_created_at').on(table.user_id, table.created_at)],
);

export const tagsToTags = sqliteTable(
	'tags_to_tags',
	{
		parent_tag_id: integer('parent_tag_id')
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' }),
		child_tag_id: integer('child_tag_id')
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' }),
	},
	(table) => [
		index('tags_to_tags_idx_child_tag_id').on(table.child_tag_id),
		unique('tags_to_tags_unique_parent_tag_id_child_tag_id').on(table.parent_tag_id, table.child_tag_id),
	],
);

export const filesToTags = sqliteTable(
	'files_to_tags',
	{
		file_id: integer('file_id')
			.notNull()
			.references(() => files.id, { onDelete: 'cascade' }),
		tag_id: integer('tag_id')
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' }),
	},
	(table) => [
		index('files_to_tags_idx_tag_id').on(table.tag_id),
		unique('files_to_tags_unique_file_id_tag_id').on(table.file_id, table.tag_id),
	],
);
