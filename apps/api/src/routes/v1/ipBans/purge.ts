import { eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';
import { folders, filesToFolders } from '@/db/schema/folders.ts';
import { ipBans } from '@/db/schema/ipBans.ts';
import { tags, filesToTags } from '@/db/schema/tags.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { ipBanPostPurgeParamsSchema } from '@/schemas/ipBans.ts';
import { AUDIT_ACTIONS, recordAuditLogFromRequest } from '@/util/auditLogs.ts';
import { removeDeletedFiles } from '@/util/fileStorage.ts';
import { invalidateQuarantineViews } from '@/util/quarantine.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);
	app.addHook('onRequest', async (_request, reply) => {
		reply.header('Cache-Control', 'no-store');
	});

	app.post(
		'/api/v1/ip-bans/:uuid/purge',
		{
			schema: {
				params: ipBanPostPurgeParamsSchema,
				response: {
					204: { description: 'No content' },
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['IP Bans'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const { permissions } = request;

			if (!permissions?.canManageIPBans || !permissions?.canManageFiles) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const dbIPBan = db
				.select({
					id: ipBans.id,
					ip: ipBans.ip,
				})
				.from(ipBans)
				.where(eq(ipBans.uuid, uuid))
				.get();

			if (!dbIPBan) {
				return reply.status(404).send({ message: 'IP Ban not found' });
			}

			const affectedIds = db
				.select({ id: fileMetadata.file_id })
				.from(fileMetadata)
				.where(eq(fileMetadata.ip, dbIPBan.ip))
				.all()
				.map((file) => file.id);
			const affectedFolders = db
				.selectDistinct({ uuid: folders.uuid })
				.from(folders)
				.innerJoin(filesToFolders, eq(folders.id, filesToFolders.folder_id))
				.where(inArray(filesToFolders.file_id, affectedIds))
				.all();
			const affectedTags = db
				.selectDistinct({ uuid: tags.uuid })
				.from(tags)
				.innerJoin(filesToTags, eq(tags.id, filesToTags.tag_id))
				.where(inArray(filesToTags.file_id, affectedIds))
				.all();
			const [filesToDeleteFromDisk, filesToDeleteFromQuarantineDisk] = db.transaction((tx) => {
				const fileIds = tx
					.select({ id: fileMetadata.file_id })
					.from(fileMetadata)
					.where(eq(fileMetadata.ip, dbIPBan.ip))
					.all();
				const ids = fileIds.flatMap((file) => (file.id === null ? [] : [file.id]));
				const filesToDeleteFromQuarantineDisk = ids.length
					? tx
							.select({ path: quarantineFiles.path })
							.from(quarantineFiles)
							.where(inArray(quarantineFiles.file_id, ids))
							.all()
					: [];
				const filesToDeleteFromDisk = tx
					.delete(files)
					.where(inArray(files.id, ids))
					.returning({ identifier: files.identifier, path: files.path })
					.all();

				return [filesToDeleteFromDisk, filesToDeleteFromQuarantineDisk];
			});

			recordAuditLogFromRequest(request, {
				action: AUDIT_ACTIONS.IP_BAN_PURGED,
				targetType: 'ip_ban',
				targetUuid: uuid,
				metadata: { ip: dbIPBan.ip, filesCount: filesToDeleteFromDisk.length },
			});
			await invalidateQuarantineViews(affectedIds, affectedFolders, affectedTags);
			await removeDeletedFiles(filesToDeleteFromDisk, filesToDeleteFromQuarantineDisk);

			return reply.status(204).send();
		},
	);
};

export default route;
