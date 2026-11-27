import { eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { roles, rolesToUsers } from '@/db/schema/roles.ts';
import { getSetting } from '@/util/settings.ts';

export const DEFAULT_APP_ROLE_NAME = 'user';
export const ADMIN_APP_ROLE_NAME = 'admin';
export const DEFAULT_USER_STORAGE_QUOTA_SETTING = 'defaultUserStorageQuota';

const DEFAULT_ROLE_PERMISSIONS = {
	can_upload_files: true,
	can_create_folders: true,
	can_create_folder_links: true,
	can_create_tags: true,
	can_manage_files: false,
	can_manage_folders: false,
	can_manage_tags: false,
	can_manage_settings: false,
	can_manage_roles: false,
	can_manage_users: false,
	can_manage_ip_bans: false,
} as const;

const ADMIN_ROLE_PERMISSIONS = {
	can_upload_files: true,
	can_create_folders: true,
	can_create_folder_links: true,
	can_create_tags: true,
	can_manage_files: true,
	can_manage_folders: true,
	can_manage_tags: true,
	can_manage_settings: true,
	can_manage_roles: true,
	can_manage_users: true,
	can_manage_ip_bans: true,
} as const;

type RolePermissionSeed = typeof DEFAULT_ROLE_PERMISSIONS | typeof ADMIN_ROLE_PERMISSIONS;

const ensureRoleRecord = async ({
	name,
	permissions,
	storageQuota,
}: {
	readonly name: string;
	readonly permissions: RolePermissionSeed;
	readonly storageQuota: number;
}) => {
	let role = db.select({ id: roles.id, name: roles.name }).from(roles).where(eq(roles.name, name)).get();

	if (!role) {
		db.insert(roles)
			.values({ uuid: ulid(), name, storage_quota: storageQuota, ...permissions })
			.onConflictDoNothing()
			.run();

		role = db.select({ id: roles.id, name: roles.name }).from(roles).where(eq(roles.name, name)).get();
	}

	if (!role) {
		throw new Error(`Failed to ensure role "${name}" exists`);
	}

	return role;
};

export const ensureDefaultAppRole = async () =>
	ensureRoleRecord({
		name: DEFAULT_APP_ROLE_NAME,
		permissions: DEFAULT_ROLE_PERMISSIONS,
		storageQuota: await getSetting(DEFAULT_USER_STORAGE_QUOTA_SETTING),
	});

export const ensureAdminAppRole = async () =>
	ensureRoleRecord({
		name: ADMIN_APP_ROLE_NAME,
		permissions: ADMIN_ROLE_PERMISSIONS,
		storageQuota: -1,
	});

export const hasAppRoleAssignments = (userId: number) =>
	Boolean(db.select({ roleId: rolesToUsers.role_id }).from(rolesToUsers).where(eq(rolesToUsers.user_id, userId)).get());

export const assignAppRoleToUser = (userId: number, roleId: number) =>
	db.insert(rolesToUsers).values({ role_id: roleId, user_id: userId }).onConflictDoNothing().run();

export const assignDefaultAppRoleToUser = async (userId: number) => {
	const role = await ensureDefaultAppRole();
	assignAppRoleToUser(userId, role.id);
	return role;
};

export const getRoleUserIds = (roleId: number) =>
	db
		.select({ userId: rolesToUsers.user_id })
		.from(rolesToUsers)
		.where(eq(rolesToUsers.role_id, roleId))
		.all()
		.map((row) => row.userId)
		.filter((userId): userId is number => userId !== null);
