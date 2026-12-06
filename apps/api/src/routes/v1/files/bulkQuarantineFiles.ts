import { extname } from 'node:path';
import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { forbiddenSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { bulkFilesQuarantineBodySchema, bulkFilesUnQuarantineBodySchema } from '@/schemas/files.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { moveStoredFile, removeThumbnails } from '@/util/fileStorage.ts';
import { generateIdentifier } from '@/util/generateIdentifier.ts';
import { generateThumbnails } from '@/util/generateThumbnails.ts';
import { lowercaseUrlAlphabet } from '@/util/nanoidLowercaseUrlAlphabet.ts';
import { invalidateQuarantineViews } from '@/util/quarantine.ts';
import { isS3Path } from '@/util/s3Storage.ts';
import { getSetting } from '@/util/settings.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/files/bulk-quarantine',
		{
			schema: {
				body: bulkFilesQuarantineBodySchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					403: forbiddenSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Files'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuids, reason } = request.body;
			const { permissions } = request;
			if (!permissions?.canManageFiles)
				return reply.status(403).send({ message: 'Manage all files permission is required.' });
			const requested = [...new Set(uuids)];
			const accessible = db.select({ id: files.id }).from(files).where(inArray(files.uuid, requested)).all();
			if (accessible.length !== requested.length) return reply.status(404).send({ message: 'File not found' });

			const dbFiles = db
				.select({
					id: files.id,
					uuid: files.uuid,
					identifier: files.identifier,
					filename: files.filename,
					path: files.path,
				})
				.from(files)
				.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
				.where(and(inArray(files.uuid, uuids), isNull(quarantineFiles.file_id)))
				.all();

			const identifierLength = await getSetting('fileIdentifierLength');

			for (const dbFile of dbFiles) {
				const identifier =
					process.platform === 'win32'
						? generateIdentifier({ length: identifierLength, customAlphabet: lowercaseUrlAlphabet })
						: generateIdentifier({ length: identifierLength });
				const fileExtension = extname(dbFile.filename).toLowerCase();
				const filename = `${identifier}${fileExtension}`;

				const remote = isS3Path(dbFile.path);
				const quarantinePath = remote ? dbFile.path : `uploads/quarantine/${filename}`;
				const originalFilePath = `../../${dbFile.path}`;
				const quarantineFilePath = `../../${quarantinePath}`;
				if (!remote) await moveStoredFile(originalFilePath, quarantineFilePath);

				try {
					db.insert(quarantineFiles)
						.values({
							file_id: dbFile.id,
							uuid: ulid(),
							identifier,
							filename,
							path: quarantinePath,
							...(reason !== undefined && { reason }),
						})
						.run();
				} catch (error) {
					if (!remote) await moveStoredFile(quarantineFilePath, originalFilePath);
					throw error;
				}
				await invalidateQuarantineViews([dbFile.id]);
				recordAuditLogFromRequest(request, {
					action: AUDIT_ACTIONS.FILE_QUARANTINED,
					targetType: 'file',
					targetUuid: dbFile.uuid,
					metadata: { reason: reason ?? null },
				});
				await removeThumbnails(dbFile.identifier);
			}

			return reply.status(204).send();
		},
	);

	app.post(
		'/api/v1/files/bulk-unquarantine',
		{
			schema: {
				body: bulkFilesUnQuarantineBodySchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					403: forbiddenSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Files'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuids } = request.body;
			const { permissions } = request;
			if (!permissions?.canManageFiles)
				return reply.status(403).send({ message: 'Manage all files permission is required.' });
			const requested = [...new Set(uuids)];
			const accessible = db.select({ id: files.id }).from(files).where(inArray(files.uuid, requested)).all();
			if (accessible.length !== requested.length) return reply.status(404).send({ message: 'File not found' });

			const dbFiles = db
				.select({
					id: files.id,
					uuid: files.uuid,
					identifier: files.identifier,
					filename: files.filename,
					path: files.path,
					fileMetadata: {
						id: sql<number>`${fileMetadata.id}`.as('file_metadata_id'),
						mimeType: sql<string>`${fileMetadata.mime_type}`.as('file_metadata_mime_type'),
					},
					quarantineFile: {
						id: sql<number>`${quarantineFiles.id}`.as('quarantine_file_id'),
						path: sql<string>`${quarantineFiles.path}`.as('quarantine_path'),
					},
				})
				.from(files)
				.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
				.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
				.where(and(inArray(files.uuid, uuids), isNotNull(quarantineFiles.file_id)))
				.all();

			for (const dbFile of dbFiles) {
				const remote = isS3Path(dbFile.path);
				const quarantineFilePath = `../../${dbFile.quarantineFile?.path}`;
				const originalFilePath = `../../${dbFile.path}`;
				if (!remote) await moveStoredFile(quarantineFilePath, originalFilePath);
				try {
					db.delete(quarantineFiles).where(eq(quarantineFiles.id, dbFile.quarantineFile?.id)).run();
				} catch (error) {
					if (!remote) await moveStoredFile(originalFilePath, quarantineFilePath);
					throw error;
				}

				await invalidateQuarantineViews([dbFile.id]);
				recordAuditLogFromRequest(request, {
					action: AUDIT_ACTIONS.FILE_RESTORED,
					targetType: 'file',
					targetUuid: dbFile.uuid,
				});
				const mimeType = dbFile.fileMetadata?.mimeType ?? '';
				const isImageFile = mimeType.startsWith('image/');
				const isVideoFile = mimeType.startsWith('video/');

				await generateThumbnails({
					isVideoFile,
					isImageFile,
					filename: dbFile.filename,
					identifier: dbFile.identifier,
					fileMetadataId: dbFile.fileMetadata?.id,
				});
			}

			return reply.status(204).send();
		},
	);
};

export default route;
