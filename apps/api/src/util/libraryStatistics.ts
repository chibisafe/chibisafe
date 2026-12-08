import { and, asc, count, desc, eq, exists, sql, type SQL } from 'drizzle-orm';

import { db } from '@/db/db.ts';
import { fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';
import { filesToFolders, folders } from '@/db/schema/folders.ts';
import { filesToTags, tags } from '@/db/schema/tags.ts';
import { processingStatusSchema } from '@/schemas/entities.ts';
import type { instanceStatisticsGetResponseSchema, statisticsGetResponseSchema } from '@/schemas/statistics.ts';
import type { z } from '@/schemas/zod.ts';

const tally = (condition: SQL) => sql<number>`coalesce(sum(case when ${condition} then 1 else 0 end), 0)`;
const nonblank = (value: SQL) => sql`trim(coalesce(${value}, '')) <> ''`;

type StatisticsScope = { kind: 'personal'; userId: number } | { kind: 'instance' };
type StatisticsMetrics = Omit<z.output<typeof statisticsGetResponseSchema>, 'scope'>;

export function getLibraryStatistics({
	userId,
	topLimit,
}: {
	userId: number;
	topLimit: number;
}): z.output<typeof statisticsGetResponseSchema> {
	return { scope: 'personal', ...getStatistics({ scope: { kind: 'personal', userId }, topLimit }) };
}

export function getInstanceStatistics({
	topLimit,
}: {
	topLimit: number;
}): z.output<typeof instanceStatisticsGetResponseSchema> {
	return { scope: 'instance', ...getStatistics({ scope: { kind: 'instance' }, topLimit }) };
}

function getStatistics({ scope, topLimit }: { scope: StatisticsScope; topLimit: number }): StatisticsMetrics {
	const currentFileOwner = scope.kind === 'personal' ? eq(files.user_id, scope.userId) : undefined;
	const currentFolderOwner = scope.kind === 'personal' ? eq(folders.user_id, scope.userId) : undefined;
	const currentTagOwner = scope.kind === 'personal' ? eq(tags.user_id, scope.userId) : undefined;
	return db.transaction((tx) => {
		const inventory = tx
			.select({
				id: files.id,
				uuid: files.uuid,
				filename: files.filename,
				createdAt: files.created_at,
				metadataId: sql<number | null>`${fileMetadata.id}`.as('metadata_id'),
				originalFilename: sql<string>`coalesce(${fileMetadata.original_filename}, ${files.filename})`.as(
					'original_filename',
				),
				mimeType:
					sql<string>`coalesce(nullif(lower(trim(${fileMetadata.mime_type})), ''), 'application/octet-stream')`.as(
						'mime_type',
					),
				size: sql<number>`coalesce(${fileMetadata.size}, 0)`.as('size'),
				width: fileMetadata.original_width,
				height: fileMetadata.original_height,
				hash: fileMetadata.hash,
				source: fileMetadata.source,
				creator: fileMetadata.source_creator,
				creatorUrl: fileMetadata.source_creator_url,
				title: fileMetadata.source_title,
				notes: fileMetadata.source_notes,
				publishedDate: fileMetadata.source_published_date,
				status: fileMetadata.processing_status,
				quarantineId: quarantineFiles.file_id,
			})
			.from(files)
			.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
			.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
			.where(currentFileOwner)
			.as('inventory');

		const totalBytes = sql<number>`coalesce(sum(${inventory.size}), 0)`;
		const hasHash = nonblank(sql`${inventory.hash}`);
		const { firstUpload, latestUpload, filesWithHash, ...summary } = tx
			.select({
				totalFiles: count(),
				totalBytes,
				averageFileSize: sql<
					number | null
				>`avg(case when ${inventory.metadataId} is not null then ${inventory.size} end)`,
				filesWithMetadata: count(inventory.metadataId),
				filesWithoutMetadata: tally(sql`${inventory.metadataId} is null`),
				quarantinedFiles: count(inventory.quarantineId),
				firstUpload: sql<number | null>`min(${inventory.createdAt})`,
				latestUpload: sql<number | null>`max(${inventory.createdAt})`,
				filesWithHash: tally(hasHash),
			})
			.from(inventory)
			.get()!;

		const breakdown = (key: SQL<string>) =>
			tx
				.select({ key, count: count(), bytes: totalBytes })
				.from(inventory)
				.groupBy(key)
				.orderBy(desc(count()), asc(key))
				.all();
		const byCategory = breakdown(sql<string>`case
			when ${inventory.mimeType} like 'image/%' then 'image'
			when ${inventory.mimeType} like 'video/%' then 'video'
			when ${inventory.mimeType} like 'audio/%' then 'audio'
			when ${inventory.mimeType} like 'text/%' then 'text'
			when ${inventory.mimeType} like 'application/%' then 'application'
			else 'other' end`);
		const byMimeType = breakdown(sql<string>`${inventory.mimeType}`);
		const byExtension = breakdown(sql<string>`files_extension(${inventory.originalFilename})`);
		const activity = (format: '%Y-%m-%d' | '%Y-%m') => {
			const period = sql<string>`strftime(${format}, ${inventory.createdAt} / 1000.0, 'unixepoch')`;
			return tx
				.select({ period, count: count(), bytes: totalBytes })
				.from(inventory)
				.groupBy(period)
				.orderBy(asc(period))
				.all();
		};
		const byDay = activity('%Y-%m-%d');
		const byMonth = activity('%Y-%m');
		const busiestDay = byDay.reduce<(typeof byDay)[number] | null>(
			(busiest, day) => (!busiest || day.count > busiest.count ? day : busiest),
			null,
		);
		const extremes = (order: SQL) =>
			tx
				.select({
					uuid: inventory.uuid,
					filename: inventory.filename,
					originalFilename: inventory.originalFilename,
					mimeType: inventory.mimeType,
					size: inventory.size,
					createdAt: inventory.createdAt,
					quarantined: sql<boolean>`${inventory.quarantineId} is not null`.mapWith(Boolean),
				})
				.from(inventory)
				.where(sql`${inventory.metadataId} is not null`)
				.orderBy(order, asc(inventory.id))
				.limit(topLimit)
				.all()
				.map((file) => ({ ...file, createdAt: file.createdAt.toISOString() }));

		const duplicateGroups = tx
			.select({
				copies: count().as('copies'),
				bytes: sql<number>`sum(${inventory.size}) - max(${inventory.size})`.as('bytes'),
			})
			.from(inventory)
			.where(hasHash)
			.groupBy(inventory.hash)
			.having(sql`count(*) > 1`)
			.as('duplicate_groups');
		const duplicates = tx
			.select({
				groups: count(),
				redundantFiles: sql<number>`coalesce(sum(${duplicateGroups.copies} - 1), 0)`,
				redundantBytes: sql<number>`coalesce(sum(${duplicateGroups.bytes}), 0)`,
			})
			.from(duplicateGroups)
			.get()!;
		const hasDimensions = sql`${inventory.width} > 0 and ${inventory.height} > 0`;
		const ratio = sql`${inventory.width} * 1.0 / ${inventory.height}`;
		const mediaCounts = tx
			.select({
				totalFiles: count(),
				withDimensions: tally(hasDimensions),
				landscape: tally(sql`${hasDimensions} and ${ratio} > 1.05`),
				portrait: tally(sql`${hasDimensions} and ${ratio} < 0.95`),
				nearSquare: tally(sql`${hasDimensions} and ${ratio} between 0.95 and 1.05`),
			})
			.from(inventory)
			.where(sql`${inventory.mimeType} like 'image/%' or ${inventory.mimeType} like 'video/%'`)
			.get()!;

		const inFolder = exists(
			tx
				.select({ id: filesToFolders.file_id })
				.from(filesToFolders)
				.innerJoin(folders, eq(folders.id, filesToFolders.folder_id))
				.where(and(eq(filesToFolders.file_id, inventory.id), currentFolderOwner)),
		);
		const hasTag = exists(
			tx
				.select({ id: filesToTags.file_id })
				.from(filesToTags)
				.innerJoin(tags, eq(tags.id, filesToTags.tag_id))
				.where(and(eq(filesToTags.file_id, inventory.id), currentTagOwner)),
		);
		const memberships = tx
			.select({ filesInFolders: tally(inFolder), filesWithTags: tally(hasTag) })
			.from(inventory)
			.get()!;
		const folderCounts = tx
			.select({
				total: count(),
				populated: tally(
					exists(
						tx
							.select({ id: files.id })
							.from(filesToFolders)
							.innerJoin(files, eq(files.id, filesToFolders.file_id))
							.where(and(eq(filesToFolders.folder_id, folders.id), currentFileOwner)),
					),
				),
			})
			.from(folders)
			.where(currentFolderOwner)
			.get()!;
		const tagCounts = tx
			.select({
				total: count(),
				populated: tally(
					exists(
						tx
							.select({ id: files.id })
							.from(filesToTags)
							.innerJoin(files, eq(files.id, filesToTags.file_id))
							.where(and(eq(filesToTags.tag_id, tags.id), currentFileOwner)),
					),
				),
			})
			.from(tags)
			.where(currentTagOwner)
			.get()!;
		const sources = tx
			.select({
				filesWithSource: tally(nonblank(sql`${inventory.source}`)),
				filesWithCreator: tally(nonblank(sql`${inventory.creator}`)),
				filesWithSourceMetadata: tally(sql`${nonblank(sql`${inventory.source}`)} or
				${nonblank(sql`${inventory.creator}`)} or ${nonblank(sql`${inventory.creatorUrl}`)} or
				${nonblank(sql`${inventory.title}`)} or ${nonblank(sql`${inventory.notes}`)} or ${nonblank(sql`${inventory.publishedDate}`)}`),
			})
			.from(inventory)
			.get()!;
		const processing = tx
			.select({ status: inventory.status, count: count() })
			.from(inventory)
			.groupBy(inventory.status)
			.all();

		return {
			generatedAt: new Date().toISOString(),
			basis: 'current_inventory',
			summary,
			byCategory,
			byMimeType,
			byExtension,
			uploads: {
				timezone: 'UTC',
				firstUploadAt: firstUpload === null ? null : new Date(firstUpload).toISOString(),
				latestUploadAt: latestUpload === null ? null : new Date(latestUpload).toISOString(),
				busiestDay,
				byDay,
				byMonth,
			},
			largestFiles: extremes(desc(inventory.size)),
			smallestFiles: extremes(asc(inventory.size)),
			duplicates: { filesWithHash, ...duplicates },
			media: { ...mediaCounts, withoutDimensions: mediaCounts.totalFiles - mediaCounts.withDimensions },
			organization: {
				folders: { ...folderCounts, empty: folderCounts.total - folderCounts.populated },
				tags: { ...tagCounts, empty: tagCounts.total - tagCounts.populated },
				...memberships,
			},
			sources,
			processing: processingStatusSchema.options.map((status) => ({
				status,
				count: processing
					.filter((row) => (row.status ?? 'unknown') === status)
					.reduce((sum, row) => sum + row.count, 0),
			})),
		};
	});
}
