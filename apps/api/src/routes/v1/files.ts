import { and, count, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';
import { users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import {
	badRequestSchema,
	forbiddenSchema,
	internalServerErrorSchema,
	notFoundSchema,
	unauthorizedSchema,
} from '@/schemas/error.ts';
import { filesGetQuerySchema, filesGetResponseSchema } from '@/schemas/files.ts';
import {
	createResponseCacheKey,
	getFilesRevisionKey,
	getRevisionToken,
	sendCachedJsonResponse,
	getViewerScope,
} from '@/util/cache.ts';
import { markNSFWFiles } from '@/util/contentWarnings.ts';
import { fileSortOrder } from '@/util/fileSortOrder.ts';
import { getThumbnailVersions } from '@/util/mediaCache.ts';
import { normalizeFileCollectionItem } from '@/util/responseMappers.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.get(
		'/api/v1/files',
		{
			schema: {
				querystring: filesGetQuerySchema,
				response: {
					200: filesGetResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Files'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const {
				limit = 50,
				offset = 0,
				sort = 'newest',
				scope = 'personal',
				uploaderUuid,
				anonymous = false,
				quarantine = false,
				ip,
			} = request.query;
			const { userId, permissions } = request;
			if (scope !== 'uploader' && uploaderUuid)
				return reply.status(400).send({ message: 'Uploader UUID requires uploader scope.' });
			if (anonymous && scope !== 'all')
				return reply.status(400).send({ message: 'Anonymous files require all-files scope.' });
			if (ip && scope === 'uploader' && !permissions?.canManageFiles)
				return reply.status(403).send({ message: 'Manage all files permission is required.' });
			if (quarantine && !permissions?.canManageFiles)
				return reply.status(403).send({ message: 'Manage all files permission is required.' });
			if (scope === 'all' && !permissions?.canManageFiles)
				return reply.status(403).send({ message: 'Manage all files permission is required.' });
			if (scope === 'uploader' && !permissions?.canManageUsers)
				return reply.status(403).send({ message: 'Manage users permission is required.' });
			let ownerFilter: SQL | undefined;
			let uploader:
				| {
						readonly uuid: string;
						readonly username: string;
						readonly banned: boolean;
						readonly createdAt: Date;
						readonly updatedAt: Date;
				  }
				| undefined;
			if (scope === 'all') {
				ownerFilter = anonymous ? isNull(files.user_id) : undefined;
			} else if (scope === 'uploader') {
				if (!uploaderUuid) return reply.status(400).send({ message: 'Uploader scope requires an uploader UUID.' });
				const dbUploader = db
					.select({
						id: users.id,
						uuid: users.uuid,
						username: users.username,
						banned: users.banned,
						createdAt: users.created_at,
						updatedAt: users.updated_at,
					})
					.from(users)
					.where(eq(users.uuid, uploaderUuid))
					.get();
				if (!dbUploader) return reply.status(404).send({ message: 'User not found' });
				ownerFilter = eq(files.user_id, dbUploader.id);
				uploader = {
					uuid: dbUploader.uuid,
					username: dbUploader.username,
					banned: Boolean(dbUploader.banned),
					createdAt: dbUploader.createdAt,
					updatedAt: dbUploader.updatedAt,
				};
			} else {
				ownerFilter = eq(files.user_id, userId!);
			}
			const cacheKey = createResponseCacheKey({
				scope: getViewerScope(userId),
				route: '/api/v1/files',
				query: {
					scope,
					uploaderUuid,
					anonymous,
					canManageFiles: Boolean(permissions?.canManageFiles),
					canManageUsers: Boolean(permissions?.canManageUsers),
					limit,
					offset,
					sort,
					quarantine,
					ip,
				},
				revisions: await getRevisionToken(getFilesRevisionKey(userId)),
			});

			return sendCachedJsonResponse({
				audience: 'private',
				cacheKey,
				reply,
				request,
				logger: request.log,
				load: async () => {
					const fileFilter = and(
						ownerFilter,
						quarantine ? isNotNull(quarantineFiles.file_id) : undefined,
						ip
							? inArray(
									files.id,
									db.select({ fileId: fileMetadata.file_id }).from(fileMetadata).where(eq(fileMetadata.ip, ip)),
								)
							: undefined,
					);

					const pagination = db
						.select({
							id: files.id,
						})
						.from(files)
						.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
						.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
						.where(fileFilter)
						.orderBy(fileSortOrder(sort))
						.limit(limit)
						.offset(offset)
						.as('pagination');

					const countQuery = db
						.select({ count: count() })
						.from(files)
						.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
						.where(fileFilter)
						.get();
					const filesQuery = db
						.select({
							uuid: files.uuid,
							identifier: files.identifier,
							filename: files.filename,
							createdAt: files.created_at,
							isOwner: sql<boolean>`COALESCE(${files.user_id} = ${userId}, 0)`.mapWith(Boolean),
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
							user: {
								uuid: sql<string>`${users.uuid}`.as('user_uuid'),
								username: users.username,
								banned: users.banned,
								createdAt: sql<Date>`${users.created_at}`.mapWith(users.created_at).as('user_created_at'),
								updatedAt: sql<Date>`${users.updated_at}`.mapWith(users.updated_at).as('user_updated_at'),
							},
						})
						.from(files)
						.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
						.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id));
					const page = filesQuery
						.leftJoin(users, eq(files.user_id, users.id))
						.innerJoin(pagination, eq(files.id, pagination.id))
						.orderBy(fileSortOrder(sort))
						.all();
					const thumbnailVersions = await getThumbnailVersions(page.map((file) => file.identifier));

					const formattedResults = page.map((file) =>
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
								user: file.user,
							},
							{
								canManageFiles: Boolean(permissions?.canManageFiles),
								canViewOriginalFilename: scope === 'uploader',
								includeUser: scope === 'all' && !anonymous,
							},
						),
					);

					return {
						count: countQuery?.count ?? 0,
						results: markNSFWFiles(formattedResults),
						...(uploader ? { user: uploader } : {}),
					};
				},
			});
		},
	);
};

export default route;
