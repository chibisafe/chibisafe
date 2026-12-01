import slugify from '@sindresorhus/slugify';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { z } from 'zod/v4';
import { db } from '@/db/db.ts';
import { files, quarantineFiles } from '@/db/schema/files.ts';
import { filesToFolders, folderShare, folders } from '@/db/schema/folders.ts';
import { forbiddenSchema, notFoundSchema, internalServerErrorSchema } from '@/schemas/error.ts';
import { folderGetPublicParamsSchema } from '@/schemas/folders.ts';
import { publicZipDownloadsEnabled } from '@/util/publicZipPolicy.ts';
import { publicZipStream, MAX_ZIP_ENTRIES } from '@/util/publicZipStream.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	app.get(
		'/api/v1/folders/public/:shareIdentifier/zip',
		{
			schema: {
				params: folderGetPublicParamsSchema,
				response: {
					200: {
						content: { 'application/zip': { schema: z.string().meta({ format: 'binary' }) } },
						description: 'Public folder ZIP archive',
					},
					403: forbiddenSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Folders'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			reply.header('Cache-Control', 'no-store');
			const folder = db
				.select({ id: folders.id, name: folders.name, allowZipDownload: folderShare.allow_zip_download })
				.from(folderShare)
				.innerJoin(folders, eq(folderShare.folder_id, folders.id))
				.where(
					and(
						eq(folderShare.identifier, request.params.shareIdentifier),
						or(isNull(folderShare.expires_at), gt(folderShare.expires_at, new Date())),
					),
				)
				.get();
			if (!folder) return reply.status(404).send({ message: 'Folder link unavailable.' });
			if (!folder.allowZipDownload || !(await publicZipDownloadsEnabled()))
				return reply.status(403).send({ message: 'ZIP downloads are disabled for this share.' });
			reply
				.type('application/zip')
				.header('Content-Disposition', `attachment; filename="${slugify(folder.name) || 'shared-folder'}.zip"`);
			if (request.method === 'HEAD') return reply.send('');
			const entries = db
				.select({ filename: files.filename })
				.from(files)
				.innerJoin(filesToFolders, eq(files.id, filesToFolders.file_id))
				.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
				.where(and(eq(filesToFolders.folder_id, folder.id), isNull(quarantineFiles.file_id)))
				.orderBy(files.id)
				.limit(MAX_ZIP_ENTRIES + 1)
				.all();
			const stream = publicZipStream(entries.map(({ filename }) => ({ filename, path: `../../uploads/${filename}` })));
			return reply.send(stream as never);
		},
	);
};
export default route;
