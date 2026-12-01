import type { roles } from '@/db/schema/roles.ts';
import type { permissionsSchema } from '@/schemas/entities.ts';
import type { z } from '@/schemas/zod.ts';

export function toRolePermissionUpdate(patch: Partial<z.infer<typeof permissionsSchema>>) {
	const update: Partial<typeof roles.$inferInsert> = {};
	if (patch.canUploadFiles !== undefined) update.can_upload_files = patch.canUploadFiles;
	if (patch.canCreateFolders !== undefined) update.can_create_folders = patch.canCreateFolders;
	if (patch.canCreateFolderLinks !== undefined) update.can_create_folder_links = patch.canCreateFolderLinks;
	if (patch.canCreateTags !== undefined) update.can_create_tags = patch.canCreateTags;
	if (patch.canManageFiles !== undefined) update.can_manage_files = patch.canManageFiles;
	if (patch.canManageFolders !== undefined) update.can_manage_folders = patch.canManageFolders;
	if (patch.canManageTags !== undefined) update.can_manage_tags = patch.canManageTags;
	if (patch.canManageSettings !== undefined) update.can_manage_settings = patch.canManageSettings;
	if (patch.canManageRoles !== undefined) update.can_manage_roles = patch.canManageRoles;
	if (patch.canManageUsers !== undefined) update.can_manage_users = patch.canManageUsers;
	if (patch.canManageIPBans !== undefined) update.can_manage_ip_bans = patch.canManageIPBans;
	return update;
}
