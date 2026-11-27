import { createReadStream, createWriteStream, existsSync, type ReadStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import slugify from '@sindresorhus/slugify';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { Zip, ZipPassThrough } from 'fflate';
import { ulid } from 'ulid';
import { z } from 'zod/v4';
import { db } from '@/db/db.ts';
import { fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';
import { filesToFolders, folders, usersToFolders } from '@/db/schema/folders.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { cronMiddleware } from '@/middlewares/cron.ts';
import { badRequestSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { folderGetZipFilesParamsSchema } from '@/schemas/folders.ts';
import { backpressureZipStream } from '@/util/backpressureZipStream.ts';
import { getSetting } from '@/util/settings.ts';

function sanitizeZipEntryName(filename: string) {
	const basename = filename.replaceAll('\\', '/').split('/').pop()?.trim();
	const normalizedBasename = (basename ?? 'file').replace(/^\.+/, '');
	const safeBasename = Array.from(normalizedBasename, (character) =>
		(character.codePointAt(0) ?? 0) < 32 ? '_' : character,
	).join('');
	return safeBasename || 'file';
}

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	await app.register(cronMiddleware, {
		name: 'Delete old zip files',
		pattern: '@hourly',
		run: async () => {
			const dbFolders = db
				.select({
					id: folders.id,
					uuid: folders.uuid,
					zippedAt: folders.zipped_at,
					updatedAt: folders.updated_at,
				})
				.from(folders)
				.all();

			const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1_000);
			await Promise.all(
				dbFolders.map(async (dbFolder) => {
					if (!dbFolder.zippedAt || dbFolder.zippedAt >= twelveHoursAgo) return;
					try {
						await rm(`../../uploads/zips/${dbFolder.uuid}/files_export.zip`, { force: true });
						db.update(folders)
							.set({ zipped_at: null, updated_at: dbFolder.updatedAt })
							.where(eq(folders.id, dbFolder.id))
							.run();
					} catch (error) {
						app.log.error({ error, folderUuid: dbFolder.uuid }, 'Failed to remove expired folder ZIP');
					}
				}),
			);
		},
	});

	app.get(
		'/api/v1/folders/:uuid/zip',
		{
			schema: {
				params: folderGetZipFilesParamsSchema,
				response: {
					200: {
						content: {
							'application/octet-stream': {
								schema: z.string().meta({ format: 'binary' }),
							},
						},
						description: 'Zip archive stream',
					},
					403: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { userId } = request;

			const zippingEnabled = await getSetting('zippingEnabled');

			if (!zippingEnabled) {
				return reply.status(403).send({ message: 'Zipping is disabled.' });
			}

			const dbFolder = db
				.select({
					id: folders.id,
					userId: folders.user_id,
					uuid: folders.uuid,
					name: folders.name,
					description: folders.description,
					isNSFW: folders.is_nsfw,
					createdAt: folders.created_at,
					updatedAt: folders.updated_at,
					zippedAt: folders.zipped_at,
				})
				.from(usersToFolders)
				.innerJoin(folders, eq(folders.id, usersToFolders.folder_id))
				.where(and(eq(usersToFolders.user_id, userId!), eq(folders.uuid, uuid)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const zipPath = `../../uploads/zips/${dbFolder.uuid}`;
			const zipFilename = 'files_export.zip';
			const zipFilePath = `${zipPath}/${zipFilename}`;
			const downloadName = `files_export_${slugify(dbFolder.name, { separator: '_' })}.zip`;

			const hasQuarantinedFiles = db
				.select({ id: quarantineFiles.id })
				.from(quarantineFiles)
				.innerJoin(filesToFolders, eq(quarantineFiles.file_id, filesToFolders.file_id))
				.where(eq(filesToFolders.folder_id, dbFolder.id))
				.get();
			if (
				!hasQuarantinedFiles &&
				dbFolder.zippedAt &&
				dbFolder.zippedAt >= dbFolder.updatedAt &&
				existsSync(zipFilePath)
			) {
				return reply
					.header('content-disposition', `attachment; filename="${downloadName}"`)
					.send(createReadStream(zipFilePath) as never);
			}

			const filesQuery = db
				.select({
					uuid: files.uuid,
					filename: files.filename,
					path: files.path,
					fileMetadata: {
						uuid: sql<string>`${fileMetadata.uuid}`.as('file_metadata_uuid'),
						originalFilename: fileMetadata.original_filename,
					},
				})
				.from(files)
				.innerJoin(filesToFolders, eq(files.id, filesToFolders.file_id))
				.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
				.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
				.where(and(eq(filesToFolders.folder_id, dbFolder.id), sql`${quarantineFiles.file_id} IS NULL`))
				.orderBy(desc(files.created_at))
				.all();

			await mkdir(zipPath, { recursive: true });
			const temporaryPath = `${zipFilePath}.${ulid()}.tmp`;
			const zipWriteStream = createWriteStream(temporaryPath);
			try {
				await new Promise<void>((resolve, reject) => {
					const zip = new Zip();
					const fileReadStreams: ReadStream[] = [];
					let failed = false;
					const fail = (error: Error) => {
						if (failed) return;
						failed = true;
						for (const stream of fileReadStreams) stream.destroy();
						zipWriteStream.destroy();
						reject(error);
					};
					zipWriteStream.on('error', fail);
					zip.ondata = (error, data, final) => {
						if (error) {
							fail(error);
							return;
						}

						zipWriteStream.write(data);
						if (final) {
							zipWriteStream.end(resolve);
						}
					};

					for (const file of filesQuery) {
						const fileReadStream = createReadStream(`../../uploads/${file.filename}`);
						fileReadStreams.push(fileReadStream);
						fileReadStream.on('error', fail);
						const fileDeflate = new ZipPassThrough(
							sanitizeZipEntryName(file.fileMetadata?.originalFilename ?? file.filename),
						);

						zip.add(fileDeflate);
						backpressureZipStream(fileDeflate, zipWriteStream, (shouldApplyBackpressure) => {
							if (shouldApplyBackpressure) {
								fileReadStream.pause();
							} else {
								fileReadStream.resume();
							}
						});

						fileReadStream.on('data', (chunk) => fileDeflate.push(chunk as Buffer));
						fileReadStream.on('end', () => fileDeflate.push(new Uint8Array(0), true));
					}

					zip.end();
				});
				await rename(temporaryPath, zipFilePath);
				db.update(folders)
					.set({ zipped_at: new Date(), updated_at: dbFolder.updatedAt })
					.where(eq(folders.id, dbFolder.id))
					.run();
			} catch (error) {
				zipWriteStream.destroy();
				await rm(temporaryPath, { force: true });
				throw error;
			}

			return reply
				.header('content-disposition', `attachment; filename="${downloadName}"`)
				.send(createReadStream(zipFilePath) as never);
		},
	);
};

export default route;
