import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';
import { folders, filesToFolders, usersToFolders } from '@/db/schema/folders.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { filesGetResponseSchema } from '@/schemas/files.ts';
import { folderGetFilesParamsSchema } from '@/schemas/folders.ts';
import { paginationQuerySchema } from '@/schemas/query.ts';
import {
	createResponseCacheKey,
	getCachedValue,
	getFilesRevisionKey,
	getFolderRevisionKey,
	getFoldersRevisionKey,
	getRevisionToken,
	getViewerScope,
	sendJsonResponse,
} from '@/util/cache.ts';
import { markNSFWFiles } from '@/util/contentWarnings.ts';
import { getThumbnailVersions } from '@/util/mediaCache.ts';
import { normalizeFileCollectionItem } from '@/util/responseMappers.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.get(
		'/api/v1/folders/:uuid/files',
		{
			schema: {
				params: folderGetFilesParamsSchema,
				querystring: paginationQuerySchema,
				response: {
					200: filesGetResponseSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { limit = 50, offset = 0 } = request.query;
			const { userId, permissions } = request;
			const cacheKey = createResponseCacheKey({
				scope: getViewerScope(userId),
				route: '/api/v1/folders/:uuid/files',
				query: { canManageFiles: Boolean(permissions?.canManageFiles), limit, offset, uuid },
				revisions: await getRevisionToken(
					getFilesRevisionKey(userId),
					getFoldersRevisionKey(userId),
					getFolderRevisionKey(userId, uuid),
				),
			});

			const payload = await getCachedValue({
				cacheKey,
				logger: request.log,
				load: async () => {
					const dbFolder = db
						.select({
							id: folders.id,
						})
						.from(usersToFolders)
						.innerJoin(folders, eq(folders.id, usersToFolders.folder_id))
						.where(and(eq(usersToFolders.user_id, userId!), eq(folders.uuid, uuid)))
						.get();

					if (!dbFolder) {
						return null;
					}

					const paginationSubquery = db
						.select({
							fileId: filesToFolders.file_id,
						})
						.from(filesToFolders)
						.leftJoin(files, eq(filesToFolders.file_id, files.id))
						.where(eq(filesToFolders.folder_id, dbFolder.id))
						.orderBy(desc(files.created_at))
						.limit(limit)
						.offset(offset)
						.as('paginationSubquery');

					const countQuery = db
						.select({ count: count() })
						.from(filesToFolders)
						.where(eq(filesToFolders.folder_id, dbFolder.id))
						.get();

					const filesQuery = db
						.select({
							uuid: files.uuid,
							identifier: files.identifier,
							filename: files.filename,
							isOwner: sql<boolean>`(${files.user_id} = ${userId})`.mapWith(Boolean),
							createdAt: files.created_at,
							fileMetadata: {
								uuid: sql<string>`${fileMetadata.uuid}`.as('file_metadata_uuid'),
								originalFilename: fileMetadata.original_filename,
								source: fileMetadata.source,
								sourceCreator: fileMetadata.source_creator,
								sourceCreatorUrl: fileMetadata.source_creator_url,
								sourceTitle: fileMetadata.source_title,
								sourceNotes: fileMetadata.source_notes,
								sourcePublishedDate: fileMetadata.source_published_date,
								mimeType: fileMetadata.mime_type,
								size: fileMetadata.size,
								originalWidth: fileMetadata.original_width,
								originalHeight: fileMetadata.original_height,
								thumbnailWidth: fileMetadata.thumbnail_width,
								thumbnailHeight: fileMetadata.thumbnail_height,
								processingStatus: fileMetadata.processing_status,
								hash: fileMetadata.hash,
								ip: fileMetadata.ip,
							},
							quarantineFile: {
								uuid: sql<string>`${quarantineFiles.uuid}`.as('quarantine_file_uuid'),
								identifier: sql<string>`${quarantineFiles.identifier}`.as('quarantine_file_identifier'),
								filename: sql<string>`${quarantineFiles.filename}`.as('quarantine_file_filename'),
								reason: sql<string>`${quarantineFiles.reason}`.as('quarantine_file_reason'),
								createdAt: sql<Date>`${quarantineFiles.created_at}`
									.mapWith(quarantineFiles.created_at)
									.as('quarantine_file_created_at'),
							},
						})
						.from(files)
						.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
						.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
						.innerJoin(paginationSubquery, eq(files.id, paginationSubquery.fileId))
						.orderBy(desc(files.created_at))
						.all();
					const thumbnailVersions = await getThumbnailVersions(filesQuery.map((file) => file.identifier));

					const formattedResults = filesQuery.map((file) =>
						normalizeFileCollectionItem(
							{
								uuid: file.uuid,
								identifier: file.identifier,
								filename: file.filename,
								createdAt: file.createdAt,
								isOwner: file.isOwner,
								fileMetadata: file.fileMetadata,
								quarantineFile: file.quarantineFile,
								thumbnailVersion: thumbnailVersions.get(file.identifier) ?? null,
							},
							{ canManageFiles: Boolean(permissions?.canManageFiles) },
						),
					);

					return { count: countQuery?.count ?? 0, results: markNSFWFiles(formattedResults) };
				},
			});

			if (!payload) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			return sendJsonResponse({
				audience: 'private',
				cacheKey,
				logger: request.log,
				payload,
				reply,
				request,
			});
		},
	);
};

export default route;
