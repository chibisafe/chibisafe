import { and, count, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { tags, tagsToTags } from '@/db/schema/tags.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import type { processingStatusSchema } from '@/schemas/entities.ts';
import { badRequestSchema, internalServerErrorSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { tagCollectionQuerySchema } from '@/schemas/query.ts';
import { tagsGetResponseSchema, tagsPostBodySchema, tagsPostResponseSchema } from '@/schemas/tags.ts';
import type { z } from '@/schemas/zod.ts';
import {
	bumpRevision,
	createResponseCacheKey,
	getRevisionToken,
	getTagRevisionKey,
	getTagsRevisionKey,
	sendCachedJsonResponse,
	getViewerScope,
} from '@/util/cache.ts';
import { markNSFWCovers } from '@/util/contentWarnings.ts';
import { getThumbnailVersions } from '@/util/mediaCache.ts';
import { normalizeCoverImage, normalizeFileMetadata } from '@/util/responseMappers.ts';
import { recursiveTagsCTE } from '@/util/sqlSelections.ts';
import { getTagParents } from '@/util/tagRelations.ts';

type TagListRow = {
	uuid: string;
	name: string;
	created_at: number;
	updated_at: number;
	cover_image_uuid: string | null;
	identifier: string | null;
	filename: string | null;
	cover_image_created_at: number | null;
	cover_image_file_metadata_uuid: string | null;
	original_filename: string | null;
	mime_type: string | null;
	size: number | null;
	original_width: number | null;
	original_height: number | null;
	thumbnail_width: number | null;
	thumbnail_height: number | null;
	processing_status: z.infer<typeof processingStatusSchema> | null;
	hash: string | null;
	ip: string | null;
	files_count: number;
};

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.post(
		'/api/v1/tags',
		{
			schema: {
				body: tagsPostBodySchema,
				response: {
					200: tagsPostResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Tags'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { parents, name } = request.body;
			const { userId, permissions } = request;

			if (!permissions?.canCreateTags) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			let parentTags: { id: number; uuid: string }[] = [];
			if (parents?.length) {
				const uniqueParents = [...new Set(parents)];
				parentTags = db
					.select({
						id: tags.id,
						uuid: tags.uuid,
					})
					.from(tags)
					.where(and(eq(tags.user_id, userId!), inArray(tags.uuid, uniqueParents)))
					.all();

				if (parentTags.length !== uniqueParents.length) {
					return reply.status(400).send({ message: 'Invalid parent tags' });
				}
			}

			const returningTag = db.transaction((tx) => {
				const returningTag = tx
					.insert(tags)
					.values({
						user_id: userId!,
						uuid: ulid(),
						name,
					})
					.returning({
						id: tags.id,
						uuid: tags.uuid,
						name: tags.name,
						createdAt: tags.created_at,
						updatedAt: tags.updated_at,
					})
					.get();

				if (returningTag && parentTags?.length) {
					tx.insert(tagsToTags)
						.values(parentTags.map((parent) => ({ parent_tag_id: parent.id, child_tag_id: returningTag.id })))
						.run();
				}

				if (returningTag) {
					return returningTag;
				}

				tx.rollback();
				return undefined;
			});

			if (returningTag) {
				await bumpRevision(
					getTagsRevisionKey(userId),
					getTagRevisionKey(userId, returningTag.uuid),
					...parentTags.map((parent) => getTagRevisionKey(userId, parent.uuid)),
				);
				const { id: _, ...response } = returningTag;
				return response;
			}

			return reply.status(500).send({ message: 'Internal Server Error' });
		},
	);

	app.get(
		'/api/v1/tags',
		{
			schema: {
				querystring: tagCollectionQuerySchema,
				response: {
					200: tagsGetResponseSchema,
					401: unauthorizedSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Tags'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { limit = 50, offset = 0, query = '', sort = 'updated', parentFor } = request.query;
			const { userId } = request;
			const eligibleParent = parentFor
				? sql`tags.id NOT IN (
					WITH RECURSIVE descendants(id) AS (
						SELECT id FROM tags WHERE uuid = ${parentFor} AND user_id = ${userId!}
						UNION
						SELECT child.id FROM tags AS child
						JOIN tags_to_tags ON child.id = child_tag_id
						JOIN descendants ON parent_tag_id = descendants.id
						WHERE child.user_id = ${userId!}
					)
					SELECT id FROM descendants
				)`
				: undefined;
			const order = {
				newest: sql`created_at DESC, uuid DESC`,
				oldest: sql`created_at ASC, uuid ASC`,
				updated: sql`max(updated_at, created_at) DESC, uuid DESC`,
				'name-asc': sql`name COLLATE NOCASE ASC, uuid DESC`,
				'name-desc': sql`name COLLATE NOCASE DESC, uuid DESC`,
			}[sort];
			const cacheKey = createResponseCacheKey({
				scope: getViewerScope(userId),
				route: '/api/v1/tags',
				query: { limit, offset, query, sort, parentFor },
				revisions: await getRevisionToken(getTagsRevisionKey(userId)),
			});

			return sendCachedJsonResponse({
				audience: 'private',
				cacheKey,
				reply,
				request,
				logger: request.log,
				load: async () => {
					const countQuery = db
						.select({ count: count() })
						.from(tags)
						.where(
							and(
								eq(tags.user_id, userId!),
								eligibleParent,
								query ? sql`instr(files_casefold(${tags.name}), files_casefold(${query})) > 0` : undefined,
							),
						)
						.get();

					const tagsQuery = sql`
			WITH RECURSIVE page_tags AS (
				SELECT id, uuid, name, created_at, updated_at
				FROM tags
				WHERE user_id = ${userId!} ${eligibleParent ? sql`AND ${eligibleParent}` : sql``} ${query ? sql`AND instr(files_casefold(name), files_casefold(${query})) > 0` : sql``}
				ORDER BY ${order}
				LIMIT ${limit} OFFSET ${offset}
			),
			${recursiveTagsCTE(sql`tags.id IN (SELECT id FROM page_tags)`)},
			all_tag_files AS (
				SELECT
					recursive_tags.root_id AS tag_id,
					files.uuid,
					files.identifier,
					files.filename,
					files.created_at,
					file_metadata.uuid AS file_metadata_uuid,
					file_metadata.original_filename,
					file_metadata.mime_type,
					file_metadata.size,
					file_metadata.original_width,
					file_metadata.original_height,
					file_metadata.thumbnail_width,
					file_metadata.thumbnail_height,
file_metadata.processing_status,
					file_metadata.hash,
					file_metadata.ip
				FROM recursive_tags
				JOIN files_to_tags ON recursive_tags.id = files_to_tags.tag_id
				JOIN files ON files_to_tags.file_id = files.id
				JOIN file_metadata ON files.id = file_metadata.file_id
				WHERE (file_metadata.mime_type LIKE ${'image/%'} OR file_metadata.mime_type LIKE ${'video/%'})
 AND NOT EXISTS (SELECT 1 FROM quarantine_files WHERE quarantine_files.file_id = files.id)
			),
			cover_image AS (
				SELECT
					all_tag_files.tag_id,
					all_tag_files.uuid,
					all_tag_files.identifier,
					all_tag_files.filename,
					all_tag_files.created_at,
					all_tag_files.file_metadata_uuid,
					all_tag_files.original_filename,
					all_tag_files.mime_type,
					all_tag_files.size,
					all_tag_files.original_width,
					all_tag_files.original_height,
					all_tag_files.thumbnail_width,
					all_tag_files.thumbnail_height,
all_tag_files.processing_status,
					all_tag_files.hash,
					all_tag_files.ip,
					ROW_NUMBER() OVER (PARTITION BY all_tag_files.tag_id ORDER BY RANDOM()) AS row_number
				FROM all_tag_files
			),
			files_count AS (
				SELECT
					recursive_tags.root_id AS tag_id,
					COUNT(DISTINCT files.uuid) AS count
				FROM files_to_tags
				JOIN files ON files_to_tags.file_id = files.id
				JOIN recursive_tags ON files_to_tags.tag_id = recursive_tags.id
				GROUP BY recursive_tags.root_id
			),
			tag_data AS (
				SELECT
					tags.uuid,
					tags.name,
					tags.created_at,
					tags.updated_at,
					cover_image.uuid AS cover_image_uuid,
					cover_image.identifier,
					cover_image.filename,
					cover_image.created_at AS cover_image_created_at,
					cover_image.file_metadata_uuid AS cover_image_file_metadata_uuid,
					cover_image.original_filename,
					cover_image.mime_type,
					cover_image.size,
					cover_image.original_width,
					cover_image.original_height,
					cover_image.thumbnail_width,
					cover_image.thumbnail_height,
cover_image.processing_status,
					cover_image.hash,
					cover_image.ip,
					COALESCE(files_count.count, 0) AS files_count
				FROM page_tags AS tags
				LEFT JOIN cover_image ON tags.id = cover_image.tag_id AND cover_image.row_number = 1
				LEFT JOIN files_count ON tags.id = files_count.tag_id
			)
			SELECT * FROM tag_data
			ORDER BY ${order};
			`;

					const results = db.all<TagListRow>(tagsQuery);
					const parentsByTag = getTagParents(
						userId!,
						results.map((result) => result.uuid),
					);
					const thumbnailVersions = await getThumbnailVersions(
						results
							.map((result) => result.identifier)
							.filter(
								(identifier: string | null | undefined): identifier is string =>
									identifier !== null && identifier !== undefined,
							),
					);

					const formattedResults = results.map((result) => ({
						uuid: result.uuid,
						name: result.name,
						createdAt: new Date(result.created_at),
						updatedAt: new Date(result.updated_at),
						coverImage: normalizeCoverImage(
							result.cover_image_uuid && result.identifier && result.filename && result.cover_image_created_at !== null
								? {
										uuid: result.cover_image_uuid,
										identifier: result.identifier,
										filename: result.filename,
										createdAt: new Date(result.cover_image_created_at),
										thumbnailVersion: thumbnailVersions.get(result.identifier) ?? null,
										fileMetadata: normalizeFileMetadata({
											uuid: result.cover_image_file_metadata_uuid,
											originalFilename: result.original_filename,
											mimeType: result.mime_type,
											size: result.size,
											originalWidth: result.original_width,
											originalHeight: result.original_height,
											thumbnailWidth: result.thumbnail_width,
											thumbnailHeight: result.thumbnail_height,
											processingStatus: result.processing_status,
											hash: result.hash,
											ip: result.ip,
										}),
									}
								: null,
						),
						parents: parentsByTag.get(result.uuid) ?? [],
						filesCount: result.files_count,
					}));

					return { count: countQuery?.count ?? 0, results: markNSFWCovers(formattedResults) };
				},
			});
		},
	);
};

export default route;
