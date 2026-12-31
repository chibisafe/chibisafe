import { sql, type SQL } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import type { processingStatusSchema } from '@/schemas/entities.ts';
import type { FileSort } from '@/schemas/query.ts';
import type { sourceCreatorFilterSchema, sourceFilterSchema } from '@/schemas/source.ts';
import type { z } from '@/schemas/zod.ts';
import { markNSFWFiles } from '@/util/contentWarnings.ts';
import { fileSortOrder } from '@/util/fileSortOrder.ts';
import { fileTypeCondition } from '@/util/fileTypeCondition.ts';
import { getThumbnailVersions } from '@/util/mediaCache.ts';
import { normalizeFileCollectionItem } from '@/util/responseMappers.ts';
import { recursiveTagFilesCTE, visibleFilename } from '@/util/sqlSelections.ts';

type TaggedFileRow = {
	uuid: string;
	identifier: string;
	filename: string;
	created_at: number;
	file_user_id: number | null;
	file_metadata_uuid: string | null;
	source: string | null;
	source_creator: string | null;
	source_creator_url: string | null;
	source_title: string | null;
	source_notes: string | null;
	source_published_date: string | null;
	original_filename: string | null;
	mime_type: string | null;
	size: number | null;
	original_width: number | null;
	original_height: number | null;
	thumbnail_width: number | null;
	thumbnail_height: number | null;
	processing_status: z.infer<typeof processingStatusSchema> | null;
	hash: string | null;
	ip: string | null;
	quarantine_files_uuid: string | null;
	quarantine_files_identifier: string | null;
	quarantine_files_filename: string | null;
	quarantine_files_reason: string | null;
	quarantine_files_created_at: number | null;
	user_uuid: string | null;
	user_username: string | null;
	user_banned: number | null;
	user_created_at: number | null;
	user_updated_at: number | null;
};

type SearchType = 'all' | 'image' | 'video' | 'audio' | 'document' | 'other';
export type FileSearchScope = { readonly folderId?: number } & (
	| { readonly kind: 'personal' }
	| { readonly kind: 'all' }
	| { readonly kind: 'uploader'; readonly uploaderId: number }
);

export async function loadTaggedFiles(options: {
	readonly tagIds: readonly number[];
	readonly userId: number;
	readonly canManageFiles: boolean;
	readonly limit: number;
	readonly offset: number;
}) {
	if (!options.tagIds.length) return { count: 0, results: [] };
	return loadSearchedFiles({
		tagIds: options.tagIds,
		viewerUserId: options.userId,
		canManageFiles: options.canManageFiles,
		limit: options.limit,
		offset: options.offset,
		scope: { kind: 'personal' },
		type: 'all',
		sort: 'newest',
	});
}

export async function loadSearchedFiles({
	tagIds,
	scope,
	withoutFolders,
	scopeTagId,
	viewerUserId,
	canManageFiles,
	query,
	source,
	sourceDomain,
	sourceCreator,
	ip,
	type,
	dateFrom,
	dateTo,
	sort,
	limit,
	offset,
}: {
	readonly tagIds: readonly number[];
	readonly scope: FileSearchScope;
	readonly withoutFolders?: boolean;
	readonly scopeTagId?: number;
	readonly viewerUserId: number;
	readonly canManageFiles: boolean;
	readonly query?: string;
	readonly source?: z.infer<typeof sourceFilterSchema>;
	readonly sourceDomain?: string;
	readonly sourceCreator?: z.infer<typeof sourceCreatorFilterSchema>;
	readonly ip?: string;
	readonly type: SearchType;
	readonly dateFrom?: string;
	readonly dateTo?: string;
	readonly sort: FileSort;
	readonly limit: number;
	readonly offset: number;
}) {
	const rootTagIds = [...new Set([...tagIds, ...(scopeTagId ? [scopeTagId] : [])])];
	const tagCondition = rootTagIds.length
		? sql`tags.id IN (${sql.join(
				rootTagIds.map((id) => sql`${id}`),
				sql`,`,
			)})`
		: null;
	const cte = tagCondition ? sql`WITH RECURSIVE ${recursiveTagFilesCTE(tagCondition)}` : sql``;
	const mime = sql`COALESCE(file_metadata.mime_type, '')`;
	const filename = visibleFilename(viewerUserId, canManageFiles || scope.kind === 'uploader');
	const typeCondition = fileTypeCondition(type, mime, sql`files_casefold(${filename})`);
	const conditions: SQL[] = [];
	if (scope.kind === 'personal' && (!scope.folderId || (ip && !canManageFiles)))
		conditions.push(sql`files.user_id = ${viewerUserId}`);
	if (scope.kind === 'uploader') conditions.push(sql`files.user_id = ${scope.uploaderId}`);
	if (scope.folderId)
		conditions.push(sql`files.id IN (SELECT file_id FROM files_to_folders WHERE folder_id = ${scope.folderId})`);
	if (withoutFolders) conditions.push(sql`NOT EXISTS (SELECT 1 FROM files_to_folders WHERE file_id = files.id)`);
	if (tagIds.length)
		conditions.push(
			sql`files.id IN (SELECT file_id FROM all_tag_files WHERE root_id IN (${sql.join(
				tagIds.map((id) => sql`${id}`),
				sql`,`,
			)}))`,
		);
	if (scopeTagId) conditions.push(sql`files.id IN (SELECT file_id FROM all_tag_files WHERE root_id = ${scopeTagId})`);
	if (query?.trim()) {
		conditions.push(sql`instr(files_casefold(${filename}), files_casefold(${query.trim()})) > 0`);
	}
	if (ip) conditions.push(sql`file_metadata.ip = ${ip}`);
	if (source) {
		conditions.push(
			source.kind === 'exact'
				? sql`file_metadata.source = ${source.value}`
				: sql`files_source_contains(file_metadata.source, ${source.value}) = 1`,
		);
	}
	if (sourceDomain) conditions.push(sql`files_source_domain(file_metadata.source) = ${sourceDomain}`);
	if (sourceCreator)
		conditions.push(
			sourceCreator.kind === 'exact'
				? sql`files_casefold(file_metadata.source_creator) = files_casefold(${sourceCreator.value})`
				: sql`files_source_contains(file_metadata.source_creator, ${sourceCreator.value}) = 1`,
		);
	if (typeCondition) conditions.push(typeCondition);
	if (dateFrom) conditions.push(sql`files.created_at >= ${Date.parse(`${dateFrom}T00:00:00.000Z`)}`);
	if (dateTo) conditions.push(sql`files.created_at < ${Date.parse(`${dateTo}T00:00:00.000Z`) + 86_400_000}`);
	const where = sql.join(conditions.length ? conditions : [sql`1 = 1`], sql` AND `);
	const countQuery = sql`
		${cte}
		SELECT COUNT(*) AS count
		FROM files
		LEFT JOIN file_metadata ON files.id = file_metadata.file_id
		WHERE ${where}
	`;
	const filesQuery = sql`
		${cte}
		SELECT
			files.uuid,
			files.identifier,
			files.filename,
			files.created_at,
			files.user_id AS file_user_id,
			file_metadata.uuid AS file_metadata_uuid,
			file_metadata.original_filename,
			file_metadata.source,
			file_metadata.source_creator,
			file_metadata.source_creator_url,
			file_metadata.source_title,
			file_metadata.source_notes,
			file_metadata.source_published_date,
			file_metadata.mime_type,
			file_metadata.size,
			file_metadata.original_width,
			file_metadata.original_height,
			file_metadata.thumbnail_width,
			file_metadata.thumbnail_height,
			file_metadata.processing_status,
			file_metadata.hash,
			file_metadata.ip,
			quarantine_files.uuid AS quarantine_files_uuid,
			quarantine_files.identifier AS quarantine_files_identifier,
			quarantine_files.filename AS quarantine_files_filename,
			quarantine_files.reason AS quarantine_files_reason,
			quarantine_files.created_at AS quarantine_files_created_at,
			users.uuid AS user_uuid,
			users.username AS user_username,
			users.banned AS user_banned,
			users.created_at AS user_created_at,
			users.updated_at AS user_updated_at
		FROM files
		LEFT JOIN file_metadata ON files.id = file_metadata.file_id
		LEFT JOIN quarantine_files ON files.id = quarantine_files.file_id
		LEFT JOIN users ON files.user_id = users.id
		WHERE ${where}
		ORDER BY ${fileSortOrder(sort, filename)}
		LIMIT ${limit} OFFSET ${offset}
	`;

	const countResult = db.get<{ count: number }>(countQuery);
	const rows = db.all<TaggedFileRow>(filesQuery);
	const thumbnailVersions = await getThumbnailVersions(rows.map((row) => row.identifier));
	return {
		count: countResult?.count ?? 0,
		results: markNSFWFiles(
			rows.map((row) =>
				normalizeFileCollectionItem(
					{
						uuid: row.uuid,
						identifier: row.identifier,
						filename: row.filename,
						createdAt: new Date(row.created_at),
						isOwner: row.file_user_id === viewerUserId,
						fileMetadata: {
							uuid: row.file_metadata_uuid,
							originalFilename: row.original_filename,
							source: row.source,
							sourceCreator: row.source_creator,
							sourceCreatorUrl: row.source_creator_url,
							sourceTitle: row.source_title,
							sourceNotes: row.source_notes,
							sourcePublishedDate: row.source_published_date,
							mimeType: row.mime_type,
							size: row.size,
							originalWidth: row.original_width,
							originalHeight: row.original_height,
							thumbnailWidth: row.thumbnail_width,
							thumbnailHeight: row.thumbnail_height,
							processingStatus: row.processing_status,
							hash: row.hash,
							ip: row.ip,
						},
						quarantineFile: row.quarantine_files_uuid
							? {
									uuid: row.quarantine_files_uuid,
									identifier: row.quarantine_files_identifier,
									filename: row.quarantine_files_filename,
									reason: row.quarantine_files_reason,
									createdAt:
										row.quarantine_files_created_at === null ? null : new Date(row.quarantine_files_created_at),
								}
							: null,
						thumbnailVersion: thumbnailVersions.get(row.identifier) ?? null,
						user:
							row.user_uuid &&
							row.user_username !== null &&
							row.user_created_at !== null &&
							row.user_updated_at !== null
								? {
										uuid: row.user_uuid,
										username: row.user_username,
										banned: Boolean(row.user_banned),
										createdAt: new Date(row.user_created_at),
										updatedAt: new Date(row.user_updated_at),
									}
								: null,
					},
					{
						canManageFiles,
						canViewOriginalFilename: scope.kind === 'uploader',
						includeUser: scope.kind !== 'personal',
					},
				),
			),
		),
	};
}
