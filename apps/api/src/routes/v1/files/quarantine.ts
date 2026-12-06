import { extname } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import {
	badRequestSchema,
	forbiddenSchema,
	internalServerErrorSchema,
	notFoundSchema,
	unauthorizedSchema,
} from '@/schemas/error.ts';
import {
	filePostQuarantineResponseSchema,
	filePostQuarantineParamsSchema,
	filePostQuarantineBodySchema,
	fileDeleteQuarantineParamsSchema,
} from '@/schemas/files.ts';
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
		'/api/v1/files/:uuid/quarantine',
		{
			schema: {
				params: filePostQuarantineParamsSchema,
				body: filePostQuarantineBodySchema,
				response: {
					200: filePostQuarantineResponseSchema,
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
			const { uuid } = request.params;
			const { reason } = request.body;
			const { permissions } = request;
			if (!permissions?.canManageFiles)
				return reply.status(403).send({ message: 'Manage all files permission is required.' });

			const dbFile = db
				.select({
					id: files.id,
					uuid: files.uuid,
					identifier: files.identifier,
					filename: files.filename,
					path: files.path,
				})
				.from(files)
				.where(eq(files.uuid, uuid))
				.get();

			if (!dbFile) {
				return reply.status(404).send({ message: 'File not found' });
			}

			const dbQuarantineFile = db
				.select({ id: quarantineFiles.id })
				.from(quarantineFiles)
				.where(eq(quarantineFiles.file_id, dbFile.id))
				.get();

			if (dbQuarantineFile?.id) {
				return reply.status(400).send({ message: 'File is already quarantined' });
			}

			const identifierLength = await getSetting('fileIdentifierLength');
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

			const insertQuarantine = () =>
				db.transaction((tx) => {
					const returningQuarantineFile = tx
						.insert(quarantineFiles)
						.values({
							file_id: dbFile.id,
							uuid: ulid(),
							identifier,
							filename,
							path: quarantinePath,
							...(reason !== undefined && { reason }),
						})
						.returning({
							uuid: quarantineFiles.uuid,
							identifier: quarantineFiles.identifier,
							filename: quarantineFiles.filename,
							reason: quarantineFiles.reason,
							createdAt: quarantineFiles.created_at,
						})
						.get();

					if (returningQuarantineFile) {
						return returningQuarantineFile;
					}

					tx.rollback();
					return undefined;
				});
			let returningQuarantineFile: ReturnType<typeof insertQuarantine>;
			try {
				returningQuarantineFile = insertQuarantine();
			} catch (error) {
				if (!remote) await moveStoredFile(quarantineFilePath, originalFilePath);
				throw error;
			}

			if (!returningQuarantineFile) {
				if (!remote) await moveStoredFile(quarantineFilePath, originalFilePath);
				return reply.status(500).send({ message: 'Internal Server Error' });
			}
			await invalidateQuarantineViews([dbFile.id]);
			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.FILE_QUARANTINED,
				targetType: 'file',
				targetUuid: dbFile.uuid,
				metadata: { reason: reason ?? null },
			});
			await removeThumbnails(dbFile.identifier);

			return reply.send(returningQuarantineFile);
		},
	);

	app.delete(
		'/api/v1/files/:uuid/quarantine',
		{
			schema: {
				params: fileDeleteQuarantineParamsSchema,
				response: {
					204: { description: 'No content' },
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
			const { permissions } = request;
			if (!permissions?.canManageFiles)
				return reply.status(403).send({ message: 'Manage all files permission is required.' });
			const { uuid } = request.params;

			const dbFile = db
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
				.where(eq(files.uuid, uuid))
				.get();

			if (!dbFile) {
				return reply.status(404).send({ message: 'File not found' });
			}

			if (!dbFile.quarantineFile?.id) {
				return reply.status(400).send({ message: 'File is not quarantined' });
			}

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

			return reply.status(204).send();
		},
	);
};

export default route;
