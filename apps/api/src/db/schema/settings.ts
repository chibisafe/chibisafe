import { sql } from 'drizzle-orm';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const settings = sqliteTable('settings', {
	key: text('key').notNull().unique(),
	value: text('value', { mode: 'json' })
		.$type<{ type: string; value: unknown }>()
		.notNull()
		.default(sql`'{"type":"string","value":""}'`),
	public: integer('public', { mode: 'boolean' }).notNull().default(false),
	updated_at: integer('updated_at', { mode: 'timestamp_ms' })
		.notNull()
		.default(sql<number>`0`)
		.$onUpdate(() => new Date()),
});
