import {
	fileResult,
	filesResult,
	foldersResult,
	membershipResult,
	searchResult,
	shareListResult,
	shareResult,
	statisticsResult,
	tagsResult,
	uploadResult,
} from '@/mcp/results.ts';
import { auditLogGetQuerySchema } from '@/schemas/auditLogs.ts';
import { fileMembershipsPostBodySchema } from '@/schemas/fileMemberships.ts';
import {
	filesGetQuerySchema,
	filesSearchBodySchema,
	fileGetParamsSchema,
	filePatchBodySchema,
	filesBulkDeleteBodySchema,
	filePostRegenerateThumbnailParamsSchema,
	filePostQuarantineParamsSchema,
	filePostQuarantineBodySchema,
	fileDeleteQuarantineParamsSchema,
} from '@/schemas/files.ts';
import {
	foldersPostBodySchema,
	folderGetParamsSchema,
	folderPatchParamsSchema,
	folderPatchBodySchema,
	folderDeleteParamsSchema,
	folderGetFilesParamsSchema,
	folderGetShareParamsSchema,
	folderPostShareParamsSchema,
	folderPostShareBodySchema,
	folderPatchShareParamsSchema,
	folderPatchShareBodySchema,
	folderDeleteShareParamsSchema,
	folderGetCollaboratorsParamsSchema,
	folderPutCollaboratorsParamsSchema,
	folderPutCollaboratorsBodySchema,
	folderDeleteCollaboratorsParamsSchema,
} from '@/schemas/folders.ts';
import {
	invitesPostBodySchema,
	inviteGetParamsSchema,
	invitePatchParamsSchema,
	invitePatchBodySchema,
	inviteDeleteParamsSchema,
} from '@/schemas/invites.ts';
import {
	ipBansPostBodySchema,
	ipBanGetParamsSchema,
	ipBanPatchParamsSchema,
	ipBanPatchBodySchema,
	ipBanDeleteParamsSchema,
} from '@/schemas/ipBans.ts';
import { mcpUploadInputSchema, mcpUploadResponseSchema } from '@/schemas/mcpUpload.ts';
import { collectionQuerySchema, paginationQuerySchema, tagCollectionQuerySchema } from '@/schemas/query.ts';
import {
	rolesPostBodySchema,
	roleGetParamsSchema,
	rolePatchParamsSchema,
	rolePatchBodySchema,
	roleDeleteParamsSchema,
} from '@/schemas/roles.ts';
import { statisticsGetQuerySchema, statisticsGetResponseSchema } from '@/schemas/statistics.ts';
import {
	tagsPostBodySchema,
	tagGetParamsSchema,
	tagPatchParamsSchema,
	tagPatchBodySchema,
	tagDeleteParamsSchema,
	tagGetFilesParamsSchema,
} from '@/schemas/tags.ts';
import {
	userGetParamsSchema,
	userPatchParamsSchema,
	userPatchBodySchema,
	userGetRolesParamsSchema,
	userPatchRolesParamsSchema,
	userPatchRolesBodySchema,
} from '@/schemas/users.ts';
import { strictObject, z } from '@/schemas/zod.ts';

export const MCP_SCOPES = {
	'files:upload': 'Upload new files from user-provided download URLs, subject to your upload permission and quota.',
	'files:read': 'Search files and read file details available to your account.',
	'files:write': 'Update file sources, regenerate thumbnails, and permanently delete files available to your account.',
	'folders:read':
		'Read folders, their files, collaborators, and existing public share links available to your account.',
	'folders:write': 'Create, update, and delete folders; add or remove files; manage collaborators and public sharing.',
	'tags:read': 'Read tags and their files available to your account.',
	'tags:write': 'Create, update, and delete tags; add or remove tags on your files.',
	'users:read': 'Read users and their assigned roles, subject to your management permissions.',
	'users:write': 'Ban or unban users and replace their role assignments, subject to your management permissions.',
	'roles:read': 'Read roles and their permissions, subject to your role management permissions.',
	'roles:write': 'Create, edit, and delete roles, subject to your role management permissions.',
	'invites:read': 'Read invitation records and their status.',
	'invites:write': 'Create invitations and receive their codes; update expiry and revoke invitations.',
	'moderation:read': 'Read IP bans, subject to your IP ban management permissions.',
	'moderation:write':
		'Create, edit, and remove IP bans; quarantine and restore files, subject to your management permissions.',
	'audit:read': 'Read audit log entries, subject to your user management permissions.',
} as const;

export type McpScope = keyof typeof MCP_SCOPES;

export interface McpTool {
	readonly name: string;
	readonly description: string;
	readonly method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
	readonly path: string;
	readonly scopes: readonly McpScope[];
	readonly inputSchema: ReturnType<typeof strictObject>;
	readonly destructive: boolean;
	readonly mapResult?: (value: unknown) => { data: Record<string, unknown>; isError: boolean };
	readonly inputMode?: 'body';
	readonly fileParams?: readonly string[];
	readonly outputSchema?: ReturnType<typeof strictObject>;
	readonly openWorld?: boolean;
}

export const MCP_TOOLS: readonly McpTool[] = [
	{
		name: 'statistics_get',
		description:
			'Get statistics across your entire personal library in one call, without listing or downloading files. Includes file counts, bytes and average size, MIME/category/extension breakdowns, UTC daily and monthly upload activity, largest and smallest files, stored-hash duplicate counts, image/video orientation, source attribution coverage, processing statuses, and owned folder/tag usage. Includes quarantined files. Describes the current inventory only: deleted files, historical storage growth, downloads, and bandwidth are unavailable. Use these server-calculated values for library analytics and charts. topLimit bounds each largest/smallest list (default 5, maximum 20).',
		method: 'GET',
		path: '/api/v1/statistics',
		scopes: ['files:read', 'folders:read', 'tags:read'],
		inputSchema: strictObject({ query: statisticsGetQuerySchema.optional() }),
		outputSchema: statisticsGetResponseSchema,
		mapResult: statisticsResult,
		destructive: false,
	},
	{
		name: 'files_upload',
		description:
			"Upload one user-provided file up to 90 MiB (94,371,840 bytes), or a lower instance limit. Pass a host file reference with download_url and file_id; file_name and mime_type are optional. Other clients can use an HTTPS download URL with their own file_id. Supply filename if the reference has no suitable name. Downloads must be reachable on the public internet and need no additional cookies or Authorization headers. Large base64 data and local/sandbox paths are unsupported. The server transfers the bytes directly without chunking the MCP request. Returns the stored UUID, absolute url and imageUrl. Display each uploaded image using that result's exact imageUrl as the preview image source and its exact url as the file link. Keep each preview paired with its own upload result. Never substitute a searched, generated, remembered, or otherwise unrelated image. If imageUrl is null or cannot be rendered, show the returned file link without a substitute preview. Use folder/tag membership tools afterward to organize the upload. Optional source metadata fields are source (URL or reference), sourceCreator (artist name), sourceCreatorUrl (HTTP(S) profile URL), sourceTitle, sourceNotes, and sourcePublishedDate (YYYY-MM-DD original publication date); signed download URLs are never saved as source automatically.",
		method: 'POST',
		path: '/api/v1/upload-from-url',
		scopes: ['files:upload'],
		inputSchema: mcpUploadInputSchema,
		inputMode: 'body',
		fileParams: ['file'],
		outputSchema: mcpUploadResponseSchema.extend({
			url: z
				.url()
				.meta({ description: 'Final public URL of this stored upload. Use this exact URL for the file link.' }),
			imageUrl: z.url().nullable().meta({
				description:
					'Final public URL of this uploaded image, identical to url. Use verbatim as the preview image source. Null for non-images; show the file link when a preview is unavailable.',
			}),
		}),
		destructive: false,
		openWorld: true,
		mapResult: uploadResult,
	},
	{
		name: 'files_list',
		description:
			'List personal files, or management-authorized uploader and all-file views. Results include absolute url and imageUrl fields; use imageUrl for inline image previews. Quarantined files have null URLs. Query booleans are strings: "true" or "false".',
		method: 'GET',
		path: '/api/v1/files',
		scopes: ['files:read'],
		inputSchema: strictObject({
			query: filesGetQuerySchema.optional(),
		}),
		destructive: false,
		mapResult: filesResult,
	},
	{
		name: 'files_search',
		description:
			'Search accessible files by filename, source text or exact reference, source domain, creator or artist name, tags, folder, uploader, type, or inclusive UTC upload dates. Results include absolute url and imageUrl fields; use imageUrl for inline image previews. Use sort=newest and limit=10 for the last ten uploads. Collect all pages of matching UUIDs before changing memberships to avoid skipping results as the selection changes.',
		method: 'POST',
		path: '/api/v1/search',
		scopes: ['files:read'],
		inputSchema: strictObject({
			query: paginationQuerySchema.optional(),
			body: filesSearchBodySchema,
		}),
		destructive: false,
		mapResult: searchResult,
	},
	{
		name: 'files_get',
		description:
			"Read an owned file's details, source reference, creator name and profile URL, source title, source notes, original publication date, metadata, tags, and folders, including an absolute url for the original and imageUrl for inline image previews. Quarantined files have null URLs.",
		method: 'GET',
		path: '/api/v1/files/:uuid',
		scopes: ['files:read'],
		inputSchema: strictObject({
			params: fileGetParamsSchema,
		}),
		destructive: false,
		mapResult: fileResult,
	},
	{
		name: 'files_update_source',
		description:
			'Set or clear source metadata on an owned file: source, sourceCreator, sourceCreatorUrl (HTTP(S) profile URL), sourceTitle, sourceNotes, and sourcePublishedDate (YYYY-MM-DD original publication date). Send null or blank to clear an individual field. Omitted fields are preserved.',
		method: 'PATCH',
		path: '/api/v1/files/:uuid',
		scopes: ['files:write'],
		inputSchema: strictObject({
			params: fileGetParamsSchema,
			body: filePatchBodySchema,
		}),
		destructive: true,
	},
	{
		name: 'files_delete',
		description: 'Permanently delete the specified owned files, or management-authorized files. This cannot be undone.',
		method: 'POST',
		path: '/api/v1/files/bulk-delete',
		scopes: ['files:write'],
		inputSchema: strictObject({
			body: filesBulkDeleteBodySchema,
		}),
		destructive: true,
	},
	{
		name: 'files_regenerate_thumbnail',
		description:
			'Regenerate the thumbnail of an image or video you own or can manage when thumbnail generation is enabled.',
		method: 'POST',
		path: '/api/v1/files/:uuid/regenerate-thumbnail',
		scopes: ['files:write'],
		inputSchema: strictObject({
			params: filePostRegenerateThumbnailParamsSchema,
		}),
		destructive: false,
	},
	{
		name: 'files_quarantine',
		description: 'Quarantine a file using existing file management permissions.',
		method: 'POST',
		path: '/api/v1/files/:uuid/quarantine',
		scopes: ['moderation:write'],
		inputSchema: strictObject({
			params: filePostQuarantineParamsSchema,
			body: filePostQuarantineBodySchema,
		}),
		destructive: true,
	},
	{
		name: 'files_restore',
		description: 'Restore a quarantined file using existing file management permissions.',
		method: 'DELETE',
		path: '/api/v1/files/:uuid/quarantine',
		scopes: ['moderation:write'],
		inputSchema: strictObject({
			params: fileDeleteQuarantineParamsSchema,
		}),
		destructive: false,
	},
	{
		name: 'folders_list',
		description:
			'List accessible folders with file counts and cover images. Covers include absolute url and imageUrl fields for inline previews.',
		method: 'GET',
		path: '/api/v1/folders',
		scopes: ['folders:read'],
		inputSchema: strictObject({
			query: collectionQuerySchema.optional(),
		}),
		destructive: false,
		mapResult: foldersResult,
	},
	{
		name: 'folders_create',
		description: 'Create a folder owned by your account.',
		method: 'POST',
		path: '/api/v1/folders',
		scopes: ['folders:write'],
		inputSchema: strictObject({
			body: foldersPostBodySchema,
		}),
		destructive: false,
	},
	{
		name: 'folders_get',
		description: 'Read a folder available through your membership.',
		method: 'GET',
		path: '/api/v1/folders/:uuid',
		scopes: ['folders:read'],
		inputSchema: strictObject({
			params: folderGetParamsSchema,
		}),
		destructive: false,
	},
	{
		name: 'folders_update',
		description: 'Update the name, description, or content warning of an owned folder.',
		method: 'PATCH',
		path: '/api/v1/folders/:uuid',
		scopes: ['folders:write'],
		inputSchema: strictObject({
			params: folderPatchParamsSchema,
			body: folderPatchBodySchema,
		}),
		destructive: true,
	},
	{
		name: 'folders_delete',
		description: 'Delete an owned folder and its sharing and memberships. Files themselves are retained.',
		method: 'DELETE',
		path: '/api/v1/folders/:uuid',
		scopes: ['folders:write'],
		inputSchema: strictObject({
			params: folderDeleteParamsSchema,
		}),
		destructive: true,
	},
	{
		name: 'folders_list_files',
		description:
			'List files visible to you within an accessible folder, including absolute url and imageUrl fields. Use imageUrl to render images inline in chat.',
		method: 'GET',
		path: '/api/v1/folders/:uuid/files',
		scopes: ['folders:read'],
		inputSchema: strictObject({
			params: folderGetFilesParamsSchema,
			query: paginationQuerySchema.optional(),
		}),
		destructive: false,
		mapResult: filesResult,
	},
	{
		name: 'folders_update_files',
		description:
			'Add files to folders or remove files from folders without deleting originals. Files can belong to multiple folders; adding preserves other memberships. For a move between folders, add to the destination first and remove only successful files from the source. Collect matching UUIDs before mutations; send at most 200 files and 200 targets per call. Inspect each target result and report failures or partial completion; ALREADY_ATTACHED and NOT_ATTACHED identify unchanged memberships.',
		method: 'POST',
		path: '/api/v1/file-memberships',
		scopes: ['folders:write'],
		inputSchema: strictObject({ body: fileMembershipsPostBodySchema.extend({ targetType: z.literal('folder') }) }),
		destructive: true,
		mapResult: membershipResult,
	},
	{
		name: 'folders_list_shares',
		description:
			'List existing public links for an owned folder, including complete URLs to return directly in chat. Returned links grant public access; check expiresAt before reusing one.',
		method: 'GET',
		path: '/api/v1/folders/:uuid/share',
		scopes: ['folders:read'],
		inputSchema: strictObject({
			params: folderGetShareParamsSchema,
		}),
		destructive: false,
		mapResult: shareListResult,
	},
	{
		name: 'folders_create_share',
		description:
			'Create a public folder link and return its complete URL directly in chat. Set expiresAt to an ISO timestamp for expiry; omit it or use null for no expiry. Pass an empty body object when no options are needed. ZIP download permission is optional.',
		method: 'POST',
		path: '/api/v1/folders/:uuid/share',
		scopes: ['folders:write'],
		inputSchema: strictObject({
			params: folderPostShareParamsSchema,
			body: folderPostShareBodySchema,
		}),
		destructive: false,
		mapResult: shareResult,
	},
	{
		name: 'folders_update_share',
		description: "Change the expiry or ZIP download permission of an owned folder's public link.",
		method: 'PATCH',
		path: '/api/v1/folders/:uuid/share/:shareUuid',
		scopes: ['folders:write'],
		inputSchema: strictObject({
			params: folderPatchShareParamsSchema,
			body: folderPatchShareBodySchema,
		}),
		destructive: true,
		mapResult: shareResult,
	},
	{
		name: 'folders_delete_share',
		description: 'Revoke a public link for an owned folder.',
		method: 'DELETE',
		path: '/api/v1/folders/:uuid/share/:shareUuid',
		scopes: ['folders:write'],
		inputSchema: strictObject({
			params: folderDeleteShareParamsSchema,
		}),
		destructive: true,
	},
	{
		name: 'folders_list_collaborators',
		description: 'List collaborators on an accessible folder.',
		method: 'GET',
		path: '/api/v1/folders/:uuid/collaborators',
		scopes: ['folders:read'],
		inputSchema: strictObject({
			params: folderGetCollaboratorsParamsSchema,
		}),
		destructive: false,
	},
	{
		name: 'folders_add_collaborator',
		description: 'Add one collaborator by user UUID or username to an owned folder.',
		method: 'PUT',
		path: '/api/v1/folders/:uuid/collaborators',
		scopes: ['folders:write'],
		inputSchema: strictObject({
			params: folderPutCollaboratorsParamsSchema,
			body: folderPutCollaboratorsBodySchema,
		}),
		destructive: false,
	},
	{
		name: 'folders_remove_collaborator',
		description: 'Remove a collaborator, or leave a folder when the REST authorization permits it.',
		method: 'DELETE',
		path: '/api/v1/folders/:uuid/collaborators/:collaboratorUuid',
		scopes: ['folders:write'],
		inputSchema: strictObject({
			params: folderDeleteCollaboratorsParamsSchema,
		}),
		destructive: true,
	},
	{
		name: 'tags_list',
		description:
			'List your tags with optional search, ordering, and eligible-parent filtering. Cover images include absolute url and imageUrl fields for inline previews.',
		method: 'GET',
		path: '/api/v1/tags',
		scopes: ['tags:read'],
		inputSchema: strictObject({
			query: tagCollectionQuerySchema.optional(),
		}),
		destructive: false,
		mapResult: tagsResult,
	},
	{
		name: 'tags_create',
		description: 'Create a tag with optional parent tags.',
		method: 'POST',
		path: '/api/v1/tags',
		scopes: ['tags:write'],
		inputSchema: strictObject({
			body: tagsPostBodySchema,
		}),
		destructive: false,
	},
	{
		name: 'tags_get',
		description: 'Read your tag and its parent relationships.',
		method: 'GET',
		path: '/api/v1/tags/:uuid',
		scopes: ['tags:read'],
		inputSchema: strictObject({
			params: tagGetParamsSchema,
		}),
		destructive: false,
	},
	{
		name: 'tags_update',
		description: "Change an owned tag's name or parent relationships.",
		method: 'PATCH',
		path: '/api/v1/tags/:uuid',
		scopes: ['tags:write'],
		inputSchema: strictObject({
			params: tagPatchParamsSchema,
			body: tagPatchBodySchema,
		}),
		destructive: true,
	},
	{
		name: 'tags_delete',
		description: 'Delete an owned tag and its memberships. Files themselves are retained.',
		method: 'DELETE',
		path: '/api/v1/tags/:uuid',
		scopes: ['tags:write'],
		inputSchema: strictObject({
			params: tagDeleteParamsSchema,
		}),
		destructive: true,
	},
	{
		name: 'tags_list_files',
		description:
			'List files available through an owned tag and its descendant tags, including absolute url and imageUrl fields. Use imageUrl to render images inline in chat.',
		method: 'GET',
		path: '/api/v1/tags/:uuid/files',
		scopes: ['tags:read'],
		inputSchema: strictObject({
			params: tagGetFilesParamsSchema,
			query: paginationQuerySchema.optional(),
		}),
		destructive: false,
		mapResult: filesResult,
	},
	{
		name: 'tags_update_files',
		description:
			'Add tags to files or remove tags from files owned by your account without deleting files. To tag every image in a folder, search by folderUuid and type=image, collect all pages first, then send batches of at most 200 file UUIDs. targetUuids are tag UUIDs. Inspect per-target results and report failures or partial completion; ALREADY_ATTACHED and NOT_ATTACHED identify unchanged memberships.',
		method: 'POST',
		path: '/api/v1/file-memberships',
		scopes: ['tags:write'],
		inputSchema: strictObject({ body: fileMembershipsPostBodySchema.extend({ targetType: z.literal('tag') }) }),
		destructive: true,
		mapResult: membershipResult,
	},
	{
		name: 'users_list',
		description: 'List users with their roles and storage information using existing user management permissions.',
		method: 'GET',
		path: '/api/v1/users',
		scopes: ['users:read'],
		inputSchema: strictObject({
			query: paginationQuerySchema.optional(),
		}),
		destructive: false,
	},
	{
		name: 'users_get',
		description: 'Read a user and their roles using existing user management permissions.',
		method: 'GET',
		path: '/api/v1/users/:uuid',
		scopes: ['users:read'],
		inputSchema: strictObject({
			params: userGetParamsSchema,
		}),
		destructive: false,
	},
	{
		name: 'users_set_banned',
		description: 'Ban or unban a user. Banning revokes sessions; existing management safeguards apply.',
		method: 'PATCH',
		path: '/api/v1/users/:uuid',
		scopes: ['users:write'],
		inputSchema: strictObject({
			params: userPatchParamsSchema,
			body: userPatchBodySchema,
		}),
		destructive: true,
	},
	{
		name: 'users_get_roles',
		description: "Read a user's assigned roles using existing role management permissions.",
		method: 'GET',
		path: '/api/v1/users/:uuid/roles',
		scopes: ['users:read'],
		inputSchema: strictObject({
			params: userGetRolesParamsSchema,
		}),
		destructive: false,
	},
	{
		name: 'users_set_roles',
		description: "Replace a user's role assignments using existing role management and grant safeguards.",
		method: 'PUT',
		path: '/api/v1/users/:uuid/roles',
		scopes: ['users:write'],
		inputSchema: strictObject({
			params: userPatchRolesParamsSchema,
			body: userPatchRolesBodySchema,
		}),
		destructive: true,
	},
	{
		name: 'roles_list',
		description: 'List roles and their permissions using existing role management permissions.',
		method: 'GET',
		path: '/api/v1/roles',
		scopes: ['roles:read'],
		inputSchema: strictObject({}),
		destructive: false,
	},
	{
		name: 'roles_create',
		description: 'Create a role within your existing permission grant limits.',
		method: 'POST',
		path: '/api/v1/roles',
		scopes: ['roles:write'],
		inputSchema: strictObject({
			body: rolesPostBodySchema,
		}),
		destructive: false,
	},
	{
		name: 'roles_get',
		description: 'Read a role and its permissions using existing role management permissions.',
		method: 'GET',
		path: '/api/v1/roles/:uuid',
		scopes: ['roles:read'],
		inputSchema: strictObject({
			params: roleGetParamsSchema,
		}),
		destructive: false,
	},
	{
		name: 'roles_update',
		description: "Update a role's name, quota, or permissions within existing grant limits.",
		method: 'PATCH',
		path: '/api/v1/roles/:uuid',
		scopes: ['roles:write'],
		inputSchema: strictObject({
			params: rolePatchParamsSchema,
			body: rolePatchBodySchema,
		}),
		destructive: true,
	},
	{
		name: 'roles_delete',
		description: 'Delete a role using existing role management and administrative access safeguards.',
		method: 'DELETE',
		path: '/api/v1/roles/:uuid',
		scopes: ['roles:write'],
		inputSchema: strictObject({
			params: roleDeleteParamsSchema,
		}),
		destructive: true,
	},
	{
		name: 'invites_list',
		description: 'List invitation records and redemption status available to your account.',
		method: 'GET',
		path: '/api/v1/invites',
		scopes: ['invites:read'],
		inputSchema: strictObject({
			query: paginationQuerySchema.optional(),
		}),
		destructive: false,
	},
	{
		name: 'invites_create',
		description: 'Create an invitation and return its one-time-visible invitation code.',
		method: 'POST',
		path: '/api/v1/invites',
		scopes: ['invites:write'],
		inputSchema: strictObject({
			body: invitesPostBodySchema,
		}),
		destructive: false,
	},
	{
		name: 'invites_get',
		description: 'Read an invitation and its redemption status.',
		method: 'GET',
		path: '/api/v1/invites/:uuid',
		scopes: ['invites:read'],
		inputSchema: strictObject({
			params: inviteGetParamsSchema,
		}),
		destructive: false,
	},
	{
		name: 'invites_update',
		description: "Change an invitation's expiry. Existing invitation authorization applies.",
		method: 'PATCH',
		path: '/api/v1/invites/:uuid',
		scopes: ['invites:write'],
		inputSchema: strictObject({
			params: invitePatchParamsSchema,
			body: invitePatchBodySchema,
		}),
		destructive: true,
	},
	{
		name: 'invites_delete',
		description: 'Revoke or delete an invitation according to its current redemption state.',
		method: 'DELETE',
		path: '/api/v1/invites/:uuid',
		scopes: ['invites:write'],
		inputSchema: strictObject({
			params: inviteDeleteParamsSchema,
		}),
		destructive: true,
	},
	{
		name: 'audit_list',
		description: 'Search audit records by action, actor, target type, or date using user management permissions.',
		method: 'GET',
		path: '/api/v1/audit-logs',
		scopes: ['audit:read'],
		inputSchema: strictObject({
			query: auditLogGetQuerySchema.optional(),
		}),
		destructive: false,
	},
	{
		name: 'ip_bans_list',
		description: 'List IP bans using existing IP ban management permissions.',
		method: 'GET',
		path: '/api/v1/ip-bans',
		scopes: ['moderation:read'],
		inputSchema: strictObject({
			query: paginationQuerySchema.optional(),
		}),
		destructive: false,
	},
	{
		name: 'ip_bans_create',
		description: 'Ban an IPv4 or IPv6 address using existing IP ban management permissions.',
		method: 'POST',
		path: '/api/v1/ip-bans',
		scopes: ['moderation:write'],
		inputSchema: strictObject({
			body: ipBansPostBodySchema,
		}),
		destructive: true,
	},
	{
		name: 'ip_bans_get',
		description: 'Read an IP ban using existing IP ban management permissions.',
		method: 'GET',
		path: '/api/v1/ip-bans/:uuid',
		scopes: ['moderation:read'],
		inputSchema: strictObject({
			params: ipBanGetParamsSchema,
		}),
		destructive: false,
	},
	{
		name: 'ip_bans_update',
		description: "Change an IP ban's address or reason using existing IP ban management permissions.",
		method: 'PATCH',
		path: '/api/v1/ip-bans/:uuid',
		scopes: ['moderation:write'],
		inputSchema: strictObject({
			params: ipBanPatchParamsSchema,
			body: ipBanPatchBodySchema,
		}),
		destructive: true,
	},
	{
		name: 'ip_bans_delete',
		description: 'Remove an IP ban using existing IP ban management permissions.',
		method: 'DELETE',
		path: '/api/v1/ip-bans/:uuid',
		scopes: ['moderation:write'],
		inputSchema: strictObject({
			params: ipBanDeleteParamsSchema,
		}),
		destructive: true,
	},
];

export function findMcpOperation(method: string, routePattern: string, body?: unknown) {
	const matches = MCP_TOOLS.filter((tool) => tool.method === method && tool.path === routePattern);
	return matches.length === 1 ? matches[0] : matches.find((tool) => tool.inputSchema.safeParse({ body }).success);
}
