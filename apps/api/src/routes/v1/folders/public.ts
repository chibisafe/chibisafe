import { and, count, eq, gt, isNull, like, or, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';
import { filesToFolders, folderShare, folders } from '@/db/schema/folders.ts';
import { internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import {
	folderGetPublicParamsSchema,
	folderGetPublicResponseSchema,
	folderGetPublicFilesParamsSchema,
	folderGetPublicFilesResponseSchema,
} from '@/schemas/folders.ts';
import { publicFilesQuerySchema } from '@/schemas/query.ts';
import { createResponseCacheKey, getCachedValue, getPublicFolderRevisionKey, getRevisionToken } from '@/util/cache.ts';
import { markNSFWFiles } from '@/util/contentWarnings.ts';
import { fileTypeCondition } from '@/util/fileTypeCondition.ts';
import { getThumbnailVersions } from '@/util/mediaCache.ts';
import { publicZipDownloadsEnabled } from '@/util/publicZipPolicy.ts';
import { normalizeCoverImage, normalizeFileMetadataVisibility } from '@/util/responseMappers.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	app.addHook('onRequest', async (_request, reply) => {
		reply.header('Cache-Control', 'no-store');
	});
	app.get(
		'/api/v1/folders/public/:shareIdentifier',
		{
			schema: {
				params: folderGetPublicParamsSchema,
				response: {
					200: folderGetPublicResponseSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { shareIdentifier } = request.params;

			const dbFolder = db
				.select({
					id: folders.id,
					allowZipDownload: folderShare.allow_zip_download,
				})
				.from(folders)
				.leftJoin(folderShare, eq(folders.id, folderShare.folder_id))
				.where(
					and(
						eq(folderShare.identifier, shareIdentifier),
						or(gt(folderShare.expires_at, new Date()), isNull(folderShare.expires_at)),
					),
				)
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const cacheKey = createResponseCacheKey({
				scope: `share:${shareIdentifier}`,
				route: '/api/v1/folders/public/:shareIdentifier',
				revisions: await getRevisionToken(getPublicFolderRevisionKey(shareIdentifier)),
			});
			const payload = await getCachedValue({
				cacheKey,
				logger: request.log,
				load: async () => {
					const filesCountQuery = db
						.select({ folderId: filesToFolders.folder_id, count: count().as('count') })
						.from(filesToFolders)
						.leftJoin(files, eq(filesToFolders.file_id, files.id))
						.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
						.where(isNull(quarantineFiles.file_id))
						.groupBy(filesToFolders.folder_id)
						.as('filesCountQuery');

					const coverImageSubQuery = db
						.select({
							folderId: filesToFolders.folder_id,
							coverImageUuid: sql<string>`${files.uuid}`.as('cover_image_file_uuid'),
							coverImageIdentifier: files.identifier,
							coverImageFilename: files.filename,
							coverImageCreatedAt: sql<Date>`${files.created_at}`
								.mapWith(files.created_at)
								.as('cover_image_file_created_at'),
							coverImageFileMetadataUuid: sql<string>`${fileMetadata.uuid}`.as('cover_image_file_metadata_uuid'),
							coverImageOriginalFilename: fileMetadata.original_filename,
							coverImageMimeType: fileMetadata.mime_type,
							coverImageSize: fileMetadata.size,
							coverImageOriginalWidth: fileMetadata.original_width,
							coverImageOriginalHeight: fileMetadata.original_height,
							coverImageThumbnailWidth: fileMetadata.thumbnail_width,
							coverImageThumbnailHeight: fileMetadata.thumbnail_height,
							coverImageProcessingStatus: fileMetadata.processing_status,
							coverImageHash: fileMetadata.hash,
							coverImageIp: fileMetadata.ip,
							rowNumber: sql<number>`ROW_NUMBER() OVER (PARTITION BY ${filesToFolders.folder_id} ORDER BY RANDOM())`.as(
								'row_number',
							),
						})
						.from(filesToFolders)
						.leftJoin(files, eq(filesToFolders.file_id, files.id))
						.leftJoin(fileMetadata, eq(filesToFolders.file_id, fileMetadata.file_id))
						.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
						.where(
							and(
								or(like(fileMetadata.mime_type, 'image/%'), like(fileMetadata.mime_type, 'video/%')),
								isNull(quarantineFiles.file_id),
							),
						)
						.as('coverImageSubquery');

					const folderQuery = db
						.select({
							uuid: folders.uuid,
							name: folders.name,
							description: folders.description,
							isNSFW: folders.is_nsfw,
							createdAt: folders.created_at,
							updatedAt: folders.updated_at,
							coverImageUuid: coverImageSubQuery.coverImageUuid,
							coverImageIdentifier: coverImageSubQuery.coverImageIdentifier,
							coverImageFilename: coverImageSubQuery.coverImageFilename,
							coverImageCreatedAt: coverImageSubQuery.coverImageCreatedAt,
							coverImageFileMetadataUuid: coverImageSubQuery.coverImageFileMetadataUuid,
							coverImageOriginalFilename: coverImageSubQuery.coverImageOriginalFilename,
							coverImageMimeType: coverImageSubQuery.coverImageMimeType,
							coverImageSize: coverImageSubQuery.coverImageSize,
							coverImageOriginalWidth: coverImageSubQuery.coverImageOriginalWidth,
							coverImageOriginalHeight: coverImageSubQuery.coverImageOriginalHeight,
							coverImageThumbnailWidth: coverImageSubQuery.coverImageThumbnailWidth,
							coverImageThumbnailHeight: coverImageSubQuery.coverImageThumbnailHeight,
							coverImageProcessingStatus: coverImageSubQuery.coverImageProcessingStatus,
							coverImageHash: coverImageSubQuery.coverImageHash,
							coverImageIp: coverImageSubQuery.coverImageIp,
							filesCount: sql<number>`coalesce(${filesCountQuery.count}, 0)`,
						})
						.from(folders)
						.leftJoin(folderShare, eq(folders.id, folderShare.folder_id))
						.leftJoin(filesCountQuery, eq(filesCountQuery.folderId, dbFolder.id))
						.leftJoin(
							coverImageSubQuery,
							and(eq(coverImageSubQuery.folderId, dbFolder.id), eq(coverImageSubQuery.rowNumber, 1)),
						)
						.where(eq(folderShare.identifier, shareIdentifier))
						.get();

					if (!folderQuery) return null;

					const {
						coverImageUuid,
						coverImageIdentifier,
						coverImageFilename,
						coverImageCreatedAt,
						coverImageFileMetadataUuid,
						coverImageOriginalFilename: _coverImageOriginalFilename,
						coverImageMimeType,
						coverImageSize,
						coverImageOriginalWidth,
						coverImageOriginalHeight,
						coverImageThumbnailWidth,
						coverImageThumbnailHeight,
						coverImageProcessingStatus,
						coverImageHash,
						coverImageIp,
						...rest
					} = folderQuery;
					const coverImageVersions = await getThumbnailVersions(coverImageIdentifier ? [coverImageIdentifier] : []);

					const coverImage = normalizeCoverImage(
						coverImageUuid
							? {
									uuid: coverImageUuid,
									identifier: coverImageIdentifier,
									filename: coverImageFilename,
									createdAt: coverImageCreatedAt,
									thumbnailVersion: coverImageVersions.get(coverImageIdentifier ?? '') ?? null,
									fileMetadata: normalizeFileMetadataVisibility(
										coverImageFileMetadataUuid
											? {
													uuid: coverImageFileMetadataUuid,
													originalFilename: '',
													mimeType: coverImageMimeType,
													size: coverImageSize,
													originalWidth: coverImageOriginalWidth,
													originalHeight: coverImageOriginalHeight,
													thumbnailWidth: coverImageThumbnailWidth,
													thumbnailHeight: coverImageThumbnailHeight,
													processingStatus: coverImageProcessingStatus,
													hash: coverImageHash,
													ip: coverImageIp,
												}
											: null,
										{ includeSensitive: false },
									),
								}
							: null,
					);
					let publicMetadata: Omit<
						NonNullable<NonNullable<typeof coverImage>['fileMetadata']>,
						'source' | 'sourceCreator' | 'sourceCreatorUrl' | 'sourceTitle' | 'sourceNotes' | 'sourcePublishedDate'
					> | null = null;
					if (coverImage?.fileMetadata) {
						const {
							source: _source,
							sourceCreator: _sourceCreator,
							sourceCreatorUrl: _sourceCreatorUrl,
							sourceTitle: _sourceTitle,
							sourceNotes: _sourceNotes,
							sourcePublishedDate: _sourcePublishedDate,
							...metadata
						} = coverImage.fileMetadata;
						publicMetadata = metadata;
					}
					return {
						...rest,
						canDownloadZip: Boolean(dbFolder.allowZipDownload) && (await publicZipDownloadsEnabled()),
						coverImage: coverImage ? { ...coverImage, fileMetadata: publicMetadata } : null,
					};
				},
			});
			if (!payload) return reply.status(404).send({ message: 'Folder not found' });
			return reply.send(payload);
		},
	);

	app.get(
		'/api/v1/folders/public/:shareIdentifier/files',
		{
			schema: {
				params: folderGetPublicFilesParamsSchema,
				querystring: publicFilesQuerySchema,
				response: {
					200: folderGetPublicFilesResponseSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { shareIdentifier } = request.params;
			const { limit = 50, offset = 0, query, type = 'all', sort = 'newest' } = request.query;

			const dbFolder = db
				.select({
					id: folders.id,
				})
				.from(folders)
				.leftJoin(folderShare, eq(folders.id, folderShare.folder_id))
				.where(
					and(
						eq(folderShare.identifier, shareIdentifier),
						or(gt(folderShare.expires_at, new Date()), isNull(folderShare.expires_at)),
					),
				)
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const cacheKey = createResponseCacheKey({
				scope: `share:${shareIdentifier}`,
				route: '/api/v1/folders/public/:shareIdentifier/files',
				query: { limit, offset, query: query ?? '', type, sort },
				revisions: await getRevisionToken(getPublicFolderRevisionKey(shareIdentifier)),
			});
			const payload = await getCachedValue({
				cacheKey,
				logger: request.log,
				load: async () => {
					const condition = and(
						eq(filesToFolders.folder_id, dbFolder.id),
						isNull(quarantineFiles.file_id),
						query ? sql`instr(lower(${files.filename}), lower(${query})) > 0` : undefined,
						fileTypeCondition(type, sql`coalesce(${fileMetadata.mime_type}, '')`, sql`lower(${files.filename})`),
					);
					const orders = {
						newest: sql`${files.created_at} DESC, ${files.id} DESC`,
						oldest: sql`${files.created_at} ASC, ${files.id} ASC`,
						'name-asc': sql`${files.filename} COLLATE NOCASE ASC, ${files.id} DESC`,
						'name-desc': sql`${files.filename} COLLATE NOCASE DESC, ${files.id} DESC`,
						largest: sql`${fileMetadata.size} DESC, ${files.id} DESC`,
						smallest: sql`${fileMetadata.size} ASC, ${files.id} DESC`,
					};
					const paginationSubquery = db
						.select({
							fileId: filesToFolders.file_id,
						})
						.from(filesToFolders)
						.leftJoin(files, eq(filesToFolders.file_id, files.id))
						.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
						.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
						.where(condition)
						.orderBy(orders[sort])
						.limit(limit)
						.offset(offset)
						.as('paginationSubquery');

					const countQuery = db
						.select({ count: count() })
						.from(filesToFolders)
						.leftJoin(files, eq(filesToFolders.file_id, files.id))
						.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
						.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
						.where(condition)
						.get();

					const filesQuery = db
						.select({
							uuid: files.uuid,
							identifier: files.identifier,
							filename: files.filename,
							createdAt: files.created_at,
							fileMetadata: {
								uuid: sql<string>`${fileMetadata.uuid}`.as('file_metadata_uuid'),
								mimeType: fileMetadata.mime_type,
								size: fileMetadata.size,
								originalWidth: fileMetadata.original_width,
								originalHeight: fileMetadata.original_height,
								thumbnailWidth: fileMetadata.thumbnail_width,
								thumbnailHeight: fileMetadata.thumbnail_height,
								processingStatus: fileMetadata.processing_status,
								hash: fileMetadata.hash,
							},
						})
						.from(files)
						.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
						.innerJoin(paginationSubquery, eq(files.id, paginationSubquery.fileId))
						.orderBy(orders[sort])
						.all();
					const thumbnailVersions = await getThumbnailVersions(filesQuery.map((file) => file.identifier));

					const formattedResults = filesQuery.map((file) => ({
						...file,
						thumbnailVersion: thumbnailVersions.get(file.identifier) ?? null,
						fileMetadata: file.fileMetadata?.uuid ? { ...file.fileMetadata, hash: null } : null,
					}));

					return { count: countQuery?.count ?? 0, results: markNSFWFiles(formattedResults) };
				},
			});
			return reply.send(payload);
		},
	);
};

export default route;
