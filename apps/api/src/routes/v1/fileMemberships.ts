import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { authMiddleware } from '@/middlewares/auth.ts';
import { internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { fileMembershipsPostBodySchema, fileMembershipsPostResponseSchema } from '@/schemas/fileMemberships.ts';
import {
	bumpRevision,
	getFilesRevisionKey,
	getFolderRevisionKey,
	getFoldersRevisionKey,
	getTagRevisionKey,
	getTagsRevisionKey,
	getViewerRevisionKey,
} from '@/util/cache.ts';
import { mutateFoldersMembership, mutateTagsMembership } from '@/util/fileMemberships.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/file-memberships',
		{
			schema: {
				body: fileMembershipsPostBodySchema,
				response: {
					200: fileMembershipsPostResponseSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Files'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { targetType, operation } = request.body;
			const targetUuids = [...new Set(request.body.targetUuids)];
			const fileUuids = [...new Set(request.body.fileUuids)];
			const { userId } = request;

			if (targetType === 'folder') {
				const results = mutateFoldersMembership({
					mode: operation,
					folderUuids: targetUuids,
					fileUuids,
					userId: userId!,
				});
				await bumpRevision(
					getViewerRevisionKey(userId),
					getFilesRevisionKey(userId),
					getFoldersRevisionKey(userId),
					...targetUuids.map((uuid) => getFolderRevisionKey(userId, uuid)),
				);
				return reply.send({ results });
			}

			const results = mutateTagsMembership({
				mode: operation,
				tagUuids: targetUuids,
				fileUuids,
				userId: userId!,
			});
			await bumpRevision(
				getViewerRevisionKey(userId),
				getFilesRevisionKey(userId),
				getTagsRevisionKey(userId),
				...targetUuids.map((uuid) => getTagRevisionKey(userId, uuid)),
			);
			return reply.send({ results });
		},
	);
};

export default route;
