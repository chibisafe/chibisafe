import { and, count, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { fileMetadata, files } from '@/db/schema/files.ts';
import { folders, filesToFolders, usersToFolders } from '@/db/schema/folders.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { foldersPostBodySchema, foldersPostResponseSchema, foldersGetResponseSchema } from '@/schemas/folders.ts';
import { collectionQuerySchema } from '@/schemas/query.ts';
import {
	bumpRevision,
	createResponseCacheKey,
	getFolderRevisionKey,
	getFoldersRevisionKey,
	getRevisionToken,
	sendCachedJsonResponse,
	getViewerScope,
} from '@/util/cache.ts';
import { markNSFWCovers } from '@/util/contentWarnings.ts';
import { getThumbnailVersions } from '@/util/mediaCache.ts';
import { normalizeCoverImage, normalizeFileMetadataVisibility } from '@/util/responseMappers.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/folders',
		{
			schema: {
				body: foldersPostBodySchema,
				response: {
					200: foldersPostResponseSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { name, description, isNSFW } = request.body;
			const { userId, permissions } = request;

			if (!permissions?.canCreateFolders) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const returningFolder = db.transaction((tx) => {
				const returningFolder = tx
					.insert(folders)
					.values({
						user_id: userId!,
						uuid: ulid(),
						name,
						...(description !== undefined && description !== '' ? { description } : {}),
						...(isNSFW === undefined ? {} : { is_nsfw: isNSFW }),
					})
					.returning({
						id: folders.id,
						uuid: folders.uuid,
						name: folders.name,
						description: folders.description,
						isNSFW: folders.is_nsfw,
						createdAt: folders.created_at,
						updatedAt: folders.updated_at,
					})
					.get();
				tx.insert(usersToFolders).values({ folder_id: returningFolder.id, user_id: userId! }).run();

				if (returningFolder) {
					return returningFolder;
				}

				tx.rollback();
				return undefined;
			});

			if (returningFolder) {
				await bumpRevision(getFoldersRevisionKey(userId), getFolderRevisionKey(userId, returningFolder.uuid));
				return {
					uuid: returningFolder.uuid,
					name: returningFolder.name,
					description: returningFolder.description,
					isNSFW: returningFolder.isNSFW,
					createdAt: returningFolder.createdAt,
					updatedAt: returningFolder.updatedAt,
				};
			}

			return reply.status(500).send({ message: 'Internal Server Error' });
		},
	);

	app.get(
		'/api/v1/folders',
		{
			schema: {
				querystring: collectionQuerySchema,
				response: {
					200: foldersGetResponseSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { limit = 50, offset = 0, query = '', sort = 'updated' } = request.query;
			const { userId, permissions } = request;
			const order = {
				newest: [desc(usersToFolders.created_at), desc(usersToFolders.folder_id)],
				oldest: [sql`${usersToFolders.created_at} ASC`, sql`${usersToFolders.folder_id} ASC`],
				updated: [sql`max(${folders.updated_at}, ${folders.created_at}) DESC`, desc(usersToFolders.folder_id)],
				'name-asc': [sql`${folders.name} COLLATE NOCASE ASC`, desc(usersToFolders.folder_id)],
				'name-desc': [sql`${folders.name} COLLATE NOCASE DESC`, desc(usersToFolders.folder_id)],
			}[sort];
			const where = and(
				eq(usersToFolders.user_id, userId!),
				query ? sql`instr(files_casefold(${folders.name}), files_casefold(${query})) > 0` : undefined,
			);
			const cacheKey = createResponseCacheKey({
				scope: getViewerScope(userId),
				route: '/api/v1/folders',
				query: { canManageFiles: Boolean(permissions?.canManageFiles), limit, offset, query, sort },
				revisions: await getRevisionToken(getFoldersRevisionKey(userId)),
			});

			return sendCachedJsonResponse({
				audience: 'private',
				cacheKey,
				reply,
				request,
				logger: request.log,
				load: async () => {
					const paginationSubquery = db
						.select({
							id: usersToFolders.folder_id,
						})
						.from(usersToFolders)
						.innerJoin(folders, eq(usersToFolders.folder_id, folders.id))
						.where(where)
						.orderBy(...order)
						.limit(limit)
						.offset(offset)
						.as('paginationSubquery');

					const countQuery = db
						.select({ count: count() })
						.from(usersToFolders)
						.innerJoin(folders, eq(usersToFolders.folder_id, folders.id))
						.where(where)
						.get();

					const filesCountQuery = db
						.select({ folderId: filesToFolders.folder_id, count: count().as('count') })
						.from(filesToFolders)
						.where(inArray(filesToFolders.folder_id, db.select({ id: paginationSubquery.id }).from(paginationSubquery)))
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
							coverImageIsOwner: sql<boolean>`(${files.user_id} = ${userId})`
								.mapWith(Boolean)
								.as('cover_image_is_owner'),
							rowNumber: sql<number>`ROW_NUMBER() OVER (PARTITION BY ${filesToFolders.folder_id} ORDER BY RANDOM())`.as(
								'row_number',
							),
						})
						.from(filesToFolders)
						.leftJoin(files, eq(filesToFolders.file_id, files.id))
						.leftJoin(fileMetadata, eq(filesToFolders.file_id, fileMetadata.file_id))
						.where(
							and(
								inArray(filesToFolders.folder_id, db.select({ id: paginationSubquery.id }).from(paginationSubquery)),
								or(like(fileMetadata.mime_type, 'image/%'), like(fileMetadata.mime_type, 'video/%')),
								sql`NOT EXISTS (SELECT 1 FROM quarantine_files WHERE quarantine_files.file_id = ${files.id})`,
							),
						)
						.as('coverImageSubquery');

					const foldersQuery = db
						.select({
							uuid: folders.uuid,
							name: folders.name,
							description: folders.description,
							isNSFW: folders.is_nsfw,
							isOwner: sql<boolean>`(${folders.user_id} = ${userId})`.mapWith(Boolean),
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
							coverImageIsOwner: coverImageSubQuery.coverImageIsOwner,
							filesCount: sql<number>`coalesce(${filesCountQuery.count}, 0)`,
						})
						.from(usersToFolders)
						.innerJoin(folders, eq(usersToFolders.folder_id, folders.id))
						.leftJoin(filesCountQuery, eq(usersToFolders.folder_id, filesCountQuery.folderId))
						.leftJoin(
							coverImageSubQuery,
							and(eq(usersToFolders.folder_id, coverImageSubQuery.folderId), eq(coverImageSubQuery.rowNumber, 1)),
						)
						.innerJoin(paginationSubquery, eq(usersToFolders.folder_id, paginationSubquery.id))
						.where(eq(usersToFolders.user_id, userId!))
						.orderBy(...order)
						.all();
					const thumbnailVersions = await getThumbnailVersions(
						foldersQuery
							.map((folder) => folder.coverImageIdentifier)
							.filter((identifier): identifier is string => identifier !== null && identifier !== undefined),
					);

					const formattedResults = foldersQuery.map((folder) => {
						const {
							coverImageUuid,
							coverImageIdentifier,
							coverImageFilename,
							coverImageCreatedAt,
							coverImageFileMetadataUuid,
							coverImageOriginalFilename,
							coverImageMimeType,
							coverImageSize,
							coverImageOriginalWidth,
							coverImageOriginalHeight,
							coverImageThumbnailWidth,
							coverImageThumbnailHeight,
							coverImageProcessingStatus,
							coverImageHash,
							coverImageIp,
							coverImageIsOwner,
							...rest
						} = folder;
						const includeSensitive = Boolean(coverImageIsOwner || permissions?.canManageFiles);

						return {
							...rest,
							coverImage: normalizeCoverImage(
								coverImageUuid
									? {
											uuid: coverImageUuid,
											identifier: coverImageIdentifier,
											filename: coverImageFilename,
											createdAt: coverImageCreatedAt,
											thumbnailVersion: thumbnailVersions.get(coverImageIdentifier ?? '') ?? null,
											fileMetadata: normalizeFileMetadataVisibility(
												coverImageFileMetadataUuid
													? {
															uuid: coverImageFileMetadataUuid,
															originalFilename: includeSensitive ? coverImageOriginalFilename : '',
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
												{ includeSensitive },
											),
										}
									: null,
							),
						};
					});

					return { count: countQuery?.count ?? 0, results: markNSFWCovers(formattedResults) };
				},
			});
		},
	);
};

export default route;
