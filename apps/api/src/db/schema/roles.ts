import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
import { users } from '@/db/schema/users.ts';

export const roles = sqliteTable('roles', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	uuid: text('uuid').notNull().unique(),
	name: text('name').notNull().unique(),
	storage_quota: integer('storage_quota').notNull().default(0),
	can_upload_files: integer('can_upload_files', { mode: 'boolean' }).notNull().default(true),
	can_create_folders: integer('can_create_folders', { mode: 'boolean' }).notNull().default(true),
	can_create_folder_links: integer('can_create_folder_links', { mode: 'boolean' }).notNull().default(true),
	can_create_tags: integer('can_create_tags', { mode: 'boolean' }).notNull().default(true),
	can_manage_files: integer('can_manage_files', { mode: 'boolean' }).notNull().default(false),
	can_manage_folders: integer('can_manage_folders', { mode: 'boolean' }).notNull().default(false),
	can_manage_tags: integer('can_manage_tags', { mode: 'boolean' }).notNull().default(false),
	can_manage_settings: integer('can_manage_settings', { mode: 'boolean' }).notNull().default(false),
	can_manage_roles: integer('can_manage_roles', { mode: 'boolean' }).notNull().default(false),
	can_manage_users: integer('can_manage_users', { mode: 'boolean' }).notNull().default(false),
	can_manage_ip_bans: integer('can_manage_ip_bans', { mode: 'boolean' }).notNull().default(false),
	created_at: integer('created_at', { mode: 'timestamp_ms' })
		.notNull()
		.default(sql`(unixepoch() * 1000)`),
});

export const rolePermissionColumns = {
	canUploadFiles: roles.can_upload_files,
	canCreateFolders: roles.can_create_folders,
	canCreateFolderLinks: roles.can_create_folder_links,
	canCreateTags: roles.can_create_tags,
	canManageFiles: roles.can_manage_files,
	canManageFolders: roles.can_manage_folders,
	canManageTags: roles.can_manage_tags,
	canManageSettings: roles.can_manage_settings,
	canManageRoles: roles.can_manage_roles,
	canManageUsers: roles.can_manage_users,
	canManageIPBans: roles.can_manage_ip_bans,
} as const;

export const rolesToUsers = sqliteTable(
	'roles_to_users',
	{
		role_id: integer('role_id')
			.notNull()
			.references(() => roles.id, { onDelete: 'cascade' }),
		user_id: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
	},
	(table) => [
		index('roles_to_users_idx_user_id').on(table.user_id),
		unique('roles_to_users_unique_role_id_user_id').on(table.role_id, table.user_id),
	],
);
