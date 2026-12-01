import { max, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { fileMetadata, files } from '@/db/schema/files.ts';
import { roles } from '@/db/schema/roles.ts';

export const originalOrStoredFilename = sql<string>`COALESCE(${fileMetadata.original_filename}, ${files.filename})`;

export function visibleFilename(viewerUserId: number, canViewOtherOriginals: boolean) {
	if (canViewOtherOriginals) return originalOrStoredFilename;
	return sql<string>`CASE WHEN ${files.user_id} = ${viewerUserId} THEN ${originalOrStoredFilename} ELSE ${files.filename} END`;
}

export function jsonUuidNameArray(uuidColumn: SQLWrapper, nameColumn: SQLWrapper) {
	return sql`COALESCE(json_group_array(json_object('uuid', ${uuidColumn}, 'name', ${nameColumn})) FILTER (WHERE ${uuidColumn} IS NOT NULL AND ${nameColumn} IS NOT NULL), '[]')`.mapWith(
		(value): { name: string; uuid: string }[] => JSON.parse(String(value)),
	);
}

/**
 * Generates the `recursive_tags` CTE fragment for traversing tag hierarchies.
 * UNION deduplicates each tag/root pair, so shared descendants are visited once
 * and cycles terminate without an arbitrary depth limit.
 * @param condition - SQL WHERE condition for the base case (e.g. `sql\`tags.user_id = ${userId}\``)
 */
export function recursiveTagsCTE(condition: SQL) {
	return sql`
	recursive_tags AS (
		SELECT tags.id, tags.id AS root_id
		FROM tags
		WHERE ${condition}
		UNION
		SELECT tags.id, recursive_tags.root_id
		FROM tags
		JOIN tags_to_tags ON tags.id = tags_to_tags.child_tag_id
		JOIN recursive_tags ON tags_to_tags.parent_tag_id = recursive_tags.id
	)`;
}

/**
 * Generates the `recursive_tags` + `all_tag_files` CTEs for querying files across a tag hierarchy.
 * @param condition - SQL WHERE condition for the base case
 */
export function recursiveTagFilesCTE(condition: SQL) {
	return sql`
	${recursiveTagsCTE(condition)},
	all_tag_files AS (
		SELECT DISTINCT files_to_tags.file_id, recursive_tags.root_id
		FROM files_to_tags
		JOIN recursive_tags ON files_to_tags.tag_id = recursive_tags.id
	)`;
}

export function rolesPermissionsSelection() {
	return {
		canUploadFiles: max(roles.can_upload_files),
		canCreateFolders: max(roles.can_create_folders),
		canCreateFolderLinks: max(roles.can_create_folder_links),
		canCreateTags: max(roles.can_create_tags),
		canManageFiles: max(roles.can_manage_files),
		canManageFolders: max(roles.can_manage_folders),
		canManageTags: max(roles.can_manage_tags),
		canManageSettings: max(roles.can_manage_settings),
		canManageRoles: max(roles.can_manage_roles),
		canManageUsers: max(roles.can_manage_users),
		canManageIPBans: max(roles.can_manage_ip_bans),
	};
}
