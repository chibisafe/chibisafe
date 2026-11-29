import slugify from '@sindresorhus/slugify';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { z } from 'zod/v4';
import { db } from '@/db/db.ts';
import { fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';
import { filesToFolders, folders, usersToFolders } from '@/db/schema/folders.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { badRequestSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { folderGetZipFilesParamsSchema } from '@/schemas/folders.ts';
import { publicZipStream, MAX_ZIP_ENTRIES } from '@/util/publicZipStream.ts';
import { getSetting } from '@/util/settings.ts';
import { visibleFilename } from '@/util/sqlSelections.ts';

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
					name: folders.name,
				})
				.from(usersToFolders)
				.innerJoin(folders, eq(folders.id, usersToFolders.folder_id))
				.where(and(eq(usersToFolders.user_id, userId!), eq(folders.uuid, uuid)))
				.get();

			if (!dbFolder) {
				return reply.status(404).send({ message: 'Folder not found' });
			}

			const downloadName = `files_export_${slugify(dbFolder.name, { separator: '_' })}.zip`;
			reply
				.type('application/octet-stream')
				.header('cache-control', 'private, no-store')
				.header('content-disposition', `attachment; filename="${downloadName}"`);
			if (request.method === 'HEAD') return reply.send('');
			const filesQuery = db
				.select({
					filename: files.filename,
					entryName: visibleFilename(userId!, Boolean(request.permissions?.canManageFiles)),
				})
				.from(files)
				.innerJoin(filesToFolders, eq(files.id, filesToFolders.file_id))
				.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
				.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
				.where(and(eq(filesToFolders.folder_id, dbFolder.id), isNull(quarantineFiles.file_id)))
				.orderBy(desc(files.created_at))
				.limit(MAX_ZIP_ENTRIES + 1)
				.all();

			const stream = publicZipStream(
				filesQuery.map((file) => ({
					filename: sanitizeZipEntryName(file.entryName),
					path: `../../uploads/${file.filename}`,
				})),
			);
			return reply.send(stream as never);
		},
	);
};

export default route;
