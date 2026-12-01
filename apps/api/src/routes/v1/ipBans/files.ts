import { count, desc, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';
import { ipBans } from '@/db/schema/ipBans.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { ipBanGetFilesParamsSchema, ipBanGetFilesResponseSchema } from '@/schemas/ipBans.ts';
import { paginationQuerySchema } from '@/schemas/query.ts';
import { markNSFWFiles } from '@/util/contentWarnings.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.addHook('onRequest', async (_request, reply) => {
		reply.header('Cache-Control', 'no-store');
	});

	app.get(
		'/api/v1/ip-bans/:uuid/files',
		{
			schema: {
				params: ipBanGetFilesParamsSchema,
				querystring: paginationQuerySchema,
				response: {
					200: ipBanGetFilesResponseSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['IP Bans'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { limit = 50, offset = 0 } = request.query;
			const { permissions } = request;

			if (!permissions?.canManageIPBans) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbIPBan = db
				.select({
					id: ipBans.id,
					uuid: ipBans.uuid,
					ip: ipBans.ip,
					reason: ipBans.reason,
					createdAt: ipBans.created_at,
					updatedAt: ipBans.updated_at,
				})
				.from(ipBans)
				.where(eq(ipBans.uuid, uuid))
				.get();

			if (!dbIPBan) {
				return reply.status(404).send({ message: 'IP Ban not found' });
			}

			const pagination = db
				.select({
					id: files.id,
				})
				.from(files)
				.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
				.where(eq(fileMetadata.ip, dbIPBan.ip))
				.orderBy(desc(files.created_at), desc(files.id))
				.limit(limit)
				.offset(offset)
				.as('pagination');

			const countQuery = db
				.select({ count: count() })
				.from(files)
				.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
				.where(eq(fileMetadata.ip, dbIPBan.ip))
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
				.innerJoin(pagination, eq(files.id, pagination.id))
				.orderBy(desc(files.created_at), desc(files.id))
				.all();

			const formattedResults = filesQuery.map((file) => ({
				...file,
				fileMetadata: file.fileMetadata?.uuid
					? {
							...file.fileMetadata,
						}
					: null,
				quarantineFile: file.quarantineFile?.uuid
					? {
							...file.quarantineFile,
						}
					: null,
			}));

			return reply.send({ count: countQuery?.count ?? 0, results: markNSFWFiles(formattedResults) });
		},
	);
};

export default route;
