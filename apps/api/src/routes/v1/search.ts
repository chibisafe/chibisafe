import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { db } from '@/db/db.ts';
import { files } from '@/db/schema/files.ts';
import { filesToFolders, folders, usersToFolders } from '@/db/schema/folders.ts';
import { filesToTags, tags } from '@/db/schema/tags.ts';
import { users } from '@/db/schema/users.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import {
	badRequestSchema,
	forbiddenSchema,
	internalServerErrorSchema,
	notFoundSchema,
	unauthorizedSchema,
} from '@/schemas/error.ts';
import { filesSearchBodySchema, filesSearchResponseSchema } from '@/schemas/files.ts';
import { paginationQuerySchema } from '@/schemas/query.ts';
import {
	applyPrivateNoStoreHeaders,
	createResponseCacheKey,
	getCachedValue,
	getFilesRevisionKey,
	getFoldersRevisionKey,
	getRevisionToken,
	getTagsRevisionKey,
	getViewerScope,
} from '@/util/cache.ts';
import { loadSearchedFiles, type FileSearchScope } from '@/util/taggedFiles.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/search',
		{
			schema: {
				querystring: paginationQuerySchema,
				body: filesSearchBodySchema,
				response: {
					200: filesSearchResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					403: forbiddenSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Search'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { limit = 50, offset = 0 } = request.query;
			const {
				scope: requestedScope,
				tagUuids = [],
				folderUuid,
				withoutFolders = false,
				scopeTagUuid,
				query,
				source,
				sourceDomain,
				sourceCreator,
				ip,
				type = 'all',
				dateFrom,
				dateTo,
				sort = 'newest',
			} = request.body;
			const uniqueTagUuids = [...new Set([...tagUuids, ...(scopeTagUuid ? [scopeTagUuid] : [])])];
			const { userId, permissions } = request;
			if (dateFrom && dateTo && dateFrom > dateTo) {
				return reply.status(400).send({ message: 'The first date must be before the last date.' });
			}
			if (ip && requestedScope?.kind === 'uploader' && !permissions?.canManageFiles)
				return reply.status(403).send({ message: 'Manage all files permission is required.' });
			let searchScope: FileSearchScope = { kind: 'personal' };
			if (requestedScope?.kind === 'all') {
				if (!permissions?.canManageFiles)
					return reply.status(403).send({ message: 'Manage all files permission is required.' });
				searchScope = { kind: 'all' };
			} else if (requestedScope?.kind === 'uploader') {
				if (!permissions?.canManageUsers)
					return reply.status(403).send({ message: 'Manage users permission is required.' });
				const uploader = db
					.select({ id: users.id })
					.from(users)
					.where(eq(users.uuid, requestedScope.uploaderUuid))
					.get();
				if (!uploader) return reply.status(404).send({ message: 'User not found' });
				searchScope = { kind: 'uploader', uploaderId: uploader.id };
			}
			const dbTags = uniqueTagUuids.length
				? db
						.select({ id: tags.id, uuid: tags.uuid })
						.from(tags)
						.where(and(eq(tags.user_id, userId!), inArray(tags.uuid, uniqueTagUuids)))
						.all()
				: [];

			if (uniqueTagUuids.length !== dbTags.length) {
				return reply.status(400).send({ message: 'Invalid tags' });
			}
			const dbFolder = folderUuid
				? db
						.select({ id: folders.id })
						.from(usersToFolders)
						.innerJoin(folders, eq(folders.id, usersToFolders.folder_id))
						.where(and(eq(usersToFolders.user_id, userId!), eq(folders.uuid, folderUuid)))
						.get()
				: null;
			if (folderUuid && !dbFolder) return reply.status(400).send({ message: 'Invalid folder' });

			const searchOptions = {
				tagIds: dbTags
					.filter((tag) => tagUuids.includes(tag.uuid))
					.map((tag) => tag.id)
					.sort((left, right) => left - right),
				scope: { ...searchScope, folderId: dbFolder?.id },
				withoutFolders,
				scopeTagId: dbTags.find((tag) => tag.uuid === scopeTagUuid)?.id,
				viewerUserId: userId!,
				canManageFiles: Boolean(permissions?.canManageFiles),
				query: query?.trim() ?? '',
				source,
				sourceDomain,
				sourceCreator,
				ip,
				type,
				dateFrom,
				dateTo,
				sort,
				limit,
				offset,
			} satisfies Parameters<typeof loadSearchedFiles>[0];
			const cacheKey = createResponseCacheKey({
				scope: getViewerScope(userId),
				route: '/api/v1/search',
				query: searchOptions,
				revisions: await getRevisionToken(
					getFilesRevisionKey(userId),
					getFoldersRevisionKey(userId),
					getTagsRevisionKey(userId),
				),
			});
			applyPrivateNoStoreHeaders(reply);
			const payload = await getCachedValue({
				cacheKey,
				logger: request.log,
				load: async () => {
					const result = await loadSearchedFiles(searchOptions);
					const fileUuids = result.results.map((file) => file.uuid);
					if (!fileUuids.length) return { ...result, results: [] };

					const folderMemberships = db
						.select({ fileUuid: files.uuid, uuid: folders.uuid, name: folders.name })
						.from(filesToFolders)
						.innerJoin(files, eq(files.id, filesToFolders.file_id))
						.innerJoin(folders, eq(folders.id, filesToFolders.folder_id))
						.innerJoin(usersToFolders, eq(usersToFolders.folder_id, folders.id))
						.where(and(inArray(files.uuid, fileUuids), eq(usersToFolders.user_id, userId!)))
						.orderBy(asc(folders.name), asc(folders.uuid))
						.all();
					const tagMemberships = db
						.select({ fileUuid: files.uuid, uuid: tags.uuid, name: tags.name })
						.from(filesToTags)
						.innerJoin(files, eq(files.id, filesToTags.file_id))
						.innerJoin(tags, eq(tags.id, filesToTags.tag_id))
						.where(and(inArray(files.uuid, fileUuids), eq(tags.user_id, userId!)))
						.orderBy(asc(tags.name), asc(tags.uuid))
						.all();
					const foldersByFile = new Map<string, { uuid: string; name: string }[]>();
					const tagsByFile = new Map<string, { uuid: string; name: string }[]>();
					for (const { fileUuid, uuid, name } of folderMemberships) {
						const visible = foldersByFile.get(fileUuid) ?? [];
						visible.push({ uuid, name });
						foldersByFile.set(fileUuid, visible);
					}
					for (const { fileUuid, uuid, name } of tagMemberships) {
						const visible = tagsByFile.get(fileUuid) ?? [];
						visible.push({ uuid, name });
						tagsByFile.set(fileUuid, visible);
					}
					return {
						...result,
						results: result.results.map((file) => ({
							...file,
							folders: foldersByFile.get(file.uuid) ?? [],
							tags: tagsByFile.get(file.uuid) ?? [],
						})),
					};
				},
			});
			return reply.send(payload);
		},
	);
};

export default route;
