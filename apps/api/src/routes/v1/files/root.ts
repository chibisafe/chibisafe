import { Readable } from 'node:stream';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { z } from 'zod/v4';
import { db } from '@/db/db.ts';
import { fileExifMetadata, fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';
import { filesToFolders, folders, usersToFolders } from '@/db/schema/folders.ts';
import { filesToTags, tags } from '@/db/schema/tags.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import {
	fileGetDownloadParamsSchema,
	fileGetParamsSchema,
	filePatchBodySchema,
	filePatchResponseSchema,
	fileGetResponseSchema,
	filePostRegenerateThumbnailParamsSchema,
} from '@/schemas/files.ts';
import {
	applyPrivateNoStoreHeaders,
	bumpRevision,
	createResponseCacheKey,
	getCachedValue,
	getFilesRevisionKey,
	getFolderRevisionKey,
	getFoldersRevisionKey,
	getRevisionToken,
	getTagRevisionKey,
	getTagsRevisionKey,
	getViewerScope,
	sendJsonResponse,
} from '@/util/cache.ts';
import { openStoredFile } from '@/util/fileStorage.ts';
import { generateThumbnails } from '@/util/generateThumbnails.ts';
import { getThumbnailVersions } from '@/util/mediaCache.ts';
import { normalizeFileMetadata, normalizeQuarantineFile } from '@/util/responseMappers.ts';
import { isS3Error, isS3Path, statS3File } from '@/util/s3Storage.ts';
import { emitServerEvent } from '@/util/serverEvents.ts';
import { getSetting } from '@/util/settings.ts';
import { jsonUuidNameArray } from '@/util/sqlSelections.ts';
import { invalidateUploadCompletionCache } from '@/util/uploadCache.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.patch(
		'/api/v1/files/:uuid',
		{
			schema: {
				params: fileGetParamsSchema,
				body: filePatchBodySchema,
				response: { 200: filePatchResponseSchema, 400: badRequestSchema, 401: unauthorizedSchema, 404: notFoundSchema },
				tags: ['Files'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const file = db
				.select({ id: files.id })
				.from(files)
				.where(and(eq(files.uuid, request.params.uuid), eq(files.user_id, request.userId!)))
				.get();
			if (!file) return reply.status(404).send({ message: 'File not found' });
			const { source, sourceCreator, sourceCreatorUrl, sourceTitle, sourceNotes, sourcePublishedDate } = request.body;
			if (
				source !== undefined ||
				sourceCreator !== undefined ||
				sourceCreatorUrl !== undefined ||
				sourceTitle !== undefined ||
				sourceNotes !== undefined ||
				sourcePublishedDate !== undefined
			) {
				db.update(fileMetadata)
					.set({
						source,
						source_creator: sourceCreator,
						source_creator_url: sourceCreatorUrl,
						source_title: sourceTitle,
						source_notes: sourceNotes,
						source_published_date: sourcePublishedDate,
					})
					.where(eq(fileMetadata.file_id, file.id))
					.run();
				await invalidateUploadCompletionCache({ userId: request.userId });
			}
			const metadata = db
				.select({
					source: fileMetadata.source,
					sourceCreator: fileMetadata.source_creator,
					sourceCreatorUrl: fileMetadata.source_creator_url,
					sourceTitle: fileMetadata.source_title,
					sourceNotes: fileMetadata.source_notes,
					sourcePublishedDate: fileMetadata.source_published_date,
				})
				.from(fileMetadata)
				.where(eq(fileMetadata.file_id, file.id))
				.get();
			applyPrivateNoStoreHeaders(reply);
			return {
				source: metadata?.source ?? null,
				sourceCreator: metadata?.sourceCreator ?? null,
				sourceCreatorUrl: metadata?.sourceCreatorUrl ?? null,
				sourceTitle: metadata?.sourceTitle ?? null,
				sourceNotes: metadata?.sourceNotes ?? null,
				sourcePublishedDate: metadata?.sourcePublishedDate ?? null,
			};
		},
	);

	app.get(
		'/api/v1/files/:uuid',
		{
			schema: {
				params: fileGetParamsSchema,
				response: {
					200: fileGetResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Files'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { userId } = request;
			const cacheKey = createResponseCacheKey({
				scope: getViewerScope(userId),
				route: '/api/v1/files/:uuid',
				query: { uuid },
				revisions: await getRevisionToken(
					getFilesRevisionKey(userId),
					getFoldersRevisionKey(userId),
					getTagsRevisionKey(userId),
				),
			});

			const payload = await getCachedValue({
				cacheKey,
				logger: request.log,
				load: async () => {
					const dbFile = db
						.select({
							id: files.id,
						})
						.from(files)
						.where(and(eq(files.user_id, userId!), eq(files.uuid, uuid)))
						.get();

					if (!dbFile) {
						return null;
					}

					const fileTags = db
						.select({
							tags: jsonUuidNameArray(tags.uuid, tags.name),
						})
						.from(filesToTags)
						.leftJoin(tags, eq(filesToTags.tag_id, tags.id))
						.where(eq(filesToTags.file_id, dbFile.id))
						.get();

					const fileFolders = db
						.select({
							folders: jsonUuidNameArray(folders.uuid, folders.name),
						})
						.from(filesToFolders)
						.innerJoin(folders, eq(filesToFolders.folder_id, folders.id))
						.innerJoin(usersToFolders, eq(usersToFolders.folder_id, folders.id))
						.where(and(eq(filesToFolders.file_id, dbFile.id), eq(usersToFolders.user_id, userId!)))
						.get();

					const filesQuery = db
						.select({
							uuid: files.uuid,
							identifier: files.identifier,
							filename: files.filename,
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
							fileExifMetadata: {
								uuid: sql<string>`${fileExifMetadata.uuid}`.as('file_exif_metadata_uuid'),
								make: fileExifMetadata.make,
								orientation: fileExifMetadata.orientation,
								model: fileExifMetadata.model,
								exposureTime: fileExifMetadata.exposure_time,
								fNumber: fileExifMetadata.f_number,
								exposureProgram: fileExifMetadata.exposure_program,
								iso: fileExifMetadata.iso,
								shutterSpeed: fileExifMetadata.shutter_speed,
								aperture: fileExifMetadata.aperture,
								flash: fileExifMetadata.flash,
								focalLength: fileExifMetadata.focal_length,
								focalLength35mm: fileExifMetadata.focal_length_35mm,
								exposureMode: fileExifMetadata.exposure_mode,
								whiteBalance: fileExifMetadata.white_balance,
								lensInfo: fileExifMetadata.lens_info,
								lensModel: fileExifMetadata.lens_model,
								megapixels: fileExifMetadata.megapixels,
								fov: fileExifMetadata.fov,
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
						.leftJoin(fileExifMetadata, eq(files.id, fileExifMetadata.file_id))
						.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
						.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
						.where(eq(files.id, dbFile.id))
						.get();

					if (!filesQuery) {
						throw new Error('Internal Server Error');
					}

					const thumbnailVersions = await getThumbnailVersions([filesQuery.identifier]);
					return {
						uuid: filesQuery.uuid,
						identifier: filesQuery.identifier,
						filename: filesQuery.filename,
						createdAt: filesQuery.createdAt,
						thumbnailVersion: thumbnailVersions.get(filesQuery.identifier) ?? null,
						fileMetadata: normalizeFileMetadata(filesQuery.fileMetadata),
						fileExifMetadata: filesQuery?.fileExifMetadata?.uuid ? { ...filesQuery.fileExifMetadata } : null,
						quarantineFile: normalizeQuarantineFile(filesQuery.quarantineFile),
						tags: fileTags?.tags ?? [],
						folders: fileFolders?.folders ?? [],
					};
				},
			});

			if (!payload) {
				return reply.status(404).send({ message: 'File not found' });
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

	app.get(
		'/api/v1/files/:uuid/download',
		{
			schema: {
				params: fileGetDownloadParamsSchema,
				response: {
					200: {
						content: {
							'application/octet-stream': {
								schema: z.string().meta({ format: 'binary' }),
							},
						},
						description: 'File download stream',
					},
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Files'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { userId } = request;

			const dbFile = db
				.select({
					id: files.id,
					identifier: files.identifier,
					filename: files.filename,
					path: files.path,
					fileMetadata: {
						id: sql<number>`${fileMetadata.id}`.as('file_metadata_id'),
						mimeType: sql<string>`${fileMetadata.mime_type}`.as('file_metadata_mime_type'),
						originalFilename: sql<string>`${fileMetadata.original_filename}`.as('file_metadata_original_filename'),
					},
					quarantineFile: {
						id: sql<number>`${quarantineFiles.id}`.as('quarantine_file_id'),
						filename: sql<string>`${quarantineFiles.filename}`.as('quarantine_filename'),
					},
				})
				.from(files)
				.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
				.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
				.where(and(eq(files.user_id, userId!), eq(files.uuid, uuid)))
				.get();

			if (!dbFile) {
				return reply.status(404).send({ message: 'File not found' });
			}

			if (dbFile.quarantineFile.id) {
				return reply.status(400).send({ message: 'File is quarantined' });
			}

			const originalFilename = dbFile.fileMetadata?.originalFilename ?? dbFile.filename;
			const downloadName = originalFilename.replaceAll('\\', '/').split('/').pop() ?? dbFile.filename;
			const headerFilename = downloadName.replaceAll(/[^\u0020-\u007E]|["\\]/g, '_');
			applyPrivateNoStoreHeaders(reply);
			try {
				const remoteHead = request.method === 'HEAD' && isS3Path(dbFile.path);
				if (remoteHead) {
					const { ContentLength } = await statS3File(dbFile.path);
					if (ContentLength !== undefined) reply.header('content-length', ContentLength);
				}
				const stream = remoteHead ? Readable.from([]) : await openStoredFile(dbFile.path);
				reply.header(
					'content-disposition',
					`attachment; filename="${headerFilename}"; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
				);
				return await reply.send(stream as never);
			} catch (error) {
				if (isS3Error(error, 404)) return reply.status(404).send({ message: 'File not found' });
				throw error;
			}
		},
	);

	app.post(
		'/api/v1/files/:uuid/regenerate-thumbnail',
		{
			schema: {
				params: filePostRegenerateThumbnailParamsSchema,
				response: {
					204: { description: 'No content' },
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Files'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { authMethod, userId, permissions } = request;
			// Bulk regeneration accepts sessions and API keys. Keep OAuth grants limited to owned files.
			const canManageOtherFiles = permissions?.canManageFiles && (authMethod === 'session' || authMethod === 'api_key');

			const dbFile = db
				.select({
					id: files.id,
					ownerId: files.user_id,
					identifier: files.identifier,
					filename: files.filename,
					fileMetadata: {
						id: sql<number>`${fileMetadata.id}`.as('file_metadata_id'),
						mimeType: sql<string>`${fileMetadata.mime_type}`.as('file_metadata_mime_type'),
					},
					quarantineFile: {
						id: sql<number>`${quarantineFiles.id}`.as('quarantine_file_id'),
						filename: sql<string>`${quarantineFiles.filename}`.as('quarantine_filename'),
					},
				})
				.from(files)
				.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
				.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
				.where(and(eq(files.uuid, uuid), canManageOtherFiles ? undefined : eq(files.user_id, userId!)))
				.get();

			if (!dbFile) {
				return reply.status(404).send({ message: 'File not found' });
			}

			if (dbFile.quarantineFile.id) {
				return reply.status(400).send({ message: 'File is quarantined' });
			}

			const mimeType = dbFile.fileMetadata.mimeType ?? '';
			const isImageFile = mimeType.startsWith('image/');
			const isVideoFile = mimeType.startsWith('video/');

			if (!isImageFile && !isVideoFile)
				return reply.status(400).send({ message: 'This file does not support thumbnails.' });
			if (!(await getSetting('thumbnailGenerationEnabled')))
				return reply.status(400).send({ message: 'Thumbnail generation is disabled for this library.' });
			const generated = await generateThumbnails({
				mimeType,
				filename: dbFile.filename,
				identifier: dbFile.identifier,
				fileMetadataId: dbFile.fileMetadata.id,
			});

			const relatedFolders = db
				.selectDistinct({ uuid: folders.uuid })
				.from(filesToFolders)
				.innerJoin(folders, eq(filesToFolders.folder_id, folders.id))
				.where(eq(filesToFolders.file_id, dbFile.id))
				.all();
			const relatedTags = db
				.selectDistinct({ uuid: tags.uuid })
				.from(filesToTags)
				.innerJoin(tags, eq(filesToTags.tag_id, tags.id))
				.where(eq(filesToTags.file_id, dbFile.id))
				.all();

			const recipients = [...new Set([userId!, dbFile.ownerId])].filter((recipient) => recipient !== null);
			await bumpRevision(
				...recipients.flatMap((recipient) => [
					getFilesRevisionKey(recipient),
					getFoldersRevisionKey(recipient),
					getTagsRevisionKey(recipient),
					...relatedFolders.map((folder) => getFolderRevisionKey(recipient, folder.uuid)),
					...relatedTags.map((tag) => getTagRevisionKey(recipient, tag.uuid)),
				]),
			);

			for (const recipient of recipients) {
				emitServerEvent(recipient, generated ? 'file.postProcessing.completed' : 'file.postProcessing.failed', {
					uuid,
					identifier: dbFile.identifier,
					filename: dbFile.filename,
				});
			}
			if (!generated) return reply.status(500).send({ message: 'Thumbnail generation failed. Try again.' });

			return reply.status(204).send();
		},
	);
};

export default route;
