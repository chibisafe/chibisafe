import { sql } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text, unique, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { users } from '@/db/schema/users.ts';

export const files = sqliteTable(
	'files',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		user_id: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
		uuid: text('uuid').notNull().unique(),
		identifier: text('identifier').notNull().unique(),
		filename: text('filename').notNull().unique(),
		path: text('path').notNull().unique(),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
	},
	(table) => [index('files_idx_user_created_at').on(table.user_id, table.created_at)],
);

export const fileMetadata = sqliteTable(
	'file_metadata',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		file_id: integer('file_id')
			.notNull()
			.references(() => files.id, { onDelete: 'cascade' }),
		uuid: text('uuid').notNull().unique(),
		original_filename: text('original_filename').notNull(),
		source: text('source'),
		source_creator: text('source_creator'),
		source_creator_url: text('source_creator_url'),
		source_title: text('source_title'),
		source_notes: text('source_notes'),
		source_published_date: text('source_published_date'),
		mime_type: text('mime_type').default('application/octet-stream'),
		size: integer('size').notNull(),
		original_width: integer('original_width'),
		original_height: integer('original_height'),
		thumbnail_width: integer('thumbnail_width'),
		thumbnail_height: integer('thumbnail_height'),
		s3_thumbnail_base: text('s3_thumbnail_base'),
		processing_status: text('processing_status', { enum: ['unknown', 'pending', 'completed', 'failed', 'skipped'] })
			.notNull()
			.default('unknown'),
		hash: text('hash').notNull(),
		ip: text('ip'),
	},
	(table) => [
		unique('file_metadata_unique_file_id').on(table.file_id),
		uniqueIndex('file_metadata_idx_s3_thumbnail_base').on(table.s3_thumbnail_base),
		index('file_metadata_idx_ip').on(table.ip),
		index('file_metadata_idx_hash').on(table.hash),
	],
);

export const fileExifMetadata = sqliteTable(
	'file_exif_metadata',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		file_id: integer('file_id')
			.notNull()
			.references(() => files.id, { onDelete: 'cascade' }),
		uuid: text('uuid').notNull().unique(),
		make: text('make'),
		model: text('model'),
		orientation: integer('orientation'),
		exposure_time: text('exposure_time'),
		f_number: real('f_number'),
		exposure_program: text('exposure_program'),
		iso: integer('iso'),
		shutter_speed: text('shutter_speed'),
		aperture: real('aperture'),
		flash: text('flash'),
		focal_length: text('focal_length'),
		focal_length_35mm: text('focal_length_35mm'),
		exposure_mode: text('exposure_mode'),
		white_balance: text('white_balance'),
		lens_info: text('lens_info'),
		lens_model: text('lens_model'),
		megapixels: real('megapixels'),
		fov: text('fov'),
	},
	(table) => [unique('file_exif_metadata_unique_file_id').on(table.file_id)],
);

export const fileGPSMetadata = sqliteTable(
	'file_gps_metadata',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		file_id: integer('file_id')
			.notNull()
			.references(() => files.id, { onDelete: 'cascade' }),
		uuid: text('uuid').notNull().unique(),
		altitude: real('altitude'),
		latitude: real('latitude'),
		longitude: real('longitude'),
	},
	(table) => [unique('file_gps_metadata_unique_file_id').on(table.file_id)],
);

export const chunkFiles = sqliteTable(
	'chunk_files',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		uuid: text('uuid').notNull(),
		index: integer('index').notNull(),
		path: text('path').notNull().unique(),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
	},
	(table) => [unique('chunk_files_unique_uuid_index').on(table.uuid, table.index)],
);

export const uploadSessions = sqliteTable(
	'upload_sessions',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		uuid: text('uuid').notNull().unique(),
		user_id: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
		anonymous_token_hash: text('anonymous_token_hash'),
		result: text('result', { mode: 'json' }).$type<{ uuid: string; identifier: string; filename: string }>(),
		s3_path: text('s3_path'),
		s3_upload_id: text('s3_upload_id'),
		original_filename: text('original_filename').notNull(),
		source: text('source'),
		source_creator: text('source_creator'),
		source_creator_url: text('source_creator_url'),
		source_title: text('source_title'),
		source_notes: text('source_notes'),
		source_published_date: text('source_published_date'),
		total_size: integer('total_size').notNull(),
		chunk_size: integer('chunk_size').notNull(),
		total_chunks: integer('total_chunks').notNull(),
		folder_uuid: text('folder_uuid'),
		tag_uuid: text('tag_uuid'),
		status: text('status', { enum: ['pending', 'assembling', 'completed', 'failed', 'expired'] })
			.notNull()
			.default('pending'),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
		updated_at: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
		expires_at: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
	},
	(table) => [
		index('upload_sessions_idx_user_id').on(table.user_id),
		index('upload_sessions_idx_status').on(table.status),
	],
);

export const quarantineFiles = sqliteTable(
	'quarantine_files',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		file_id: integer('file_id')
			.notNull()
			.references(() => files.id, { onDelete: 'cascade' }),
		uuid: text('uuid').notNull().unique(),
		identifier: text('identifier').notNull().unique(),
		filename: text('filename').notNull().unique(),
		path: text('path').notNull().unique(),
		reason: text('reason'),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
	},
	(table) => [unique('quarantine_files_unique_file_id').on(table.file_id)],
);

// Deletion triggers enqueue committed paths so filesystem failures can be retried.
export const mediaCleanup = sqliteTable('media_cleanup', {
	path: text('path').primaryKey(),
});
