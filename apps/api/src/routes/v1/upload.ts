import { createWriteStream } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { authMiddleware } from '@/middlewares/auth.ts';
import { ipBanMiddleware } from '@/middlewares/ipBan.ts';
import { badRequestSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import { sourceMetadataInputSchema } from '@/schemas/source.ts';
import { uploadPostBodySchema, uploadPostHeadersSchema, uploadPostResponseSchema } from '@/schemas/upload.ts';
import { multipartValidatorCompiler } from '@/util/multipartValidator.ts';
import {
	finalizeUpload,
	resolveUploadTargets,
	schedulePostProcessing,
	UploadPolicyError,
	UploadTargetAccessError,
} from '@/util/processFile.ts';
import { getSetting } from '@/util/settings.ts';
import { invalidateUploadCompletionCache } from '@/util/uploadCache.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(ipBanMiddleware);
	await app.register(authMiddleware, { passThrough: true });

	app.post(
		'/api/v1/upload',
		{
			schema: {
				headers: uploadPostHeadersSchema,
				body: uploadPostBodySchema,
				response: {
					200: uploadPostResponseSchema,
					201: uploadPostResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					413: badRequestSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Upload'],
			} satisfies FastifyZodOpenApiSchema,
			validatorCompiler: multipartValidatorCompiler,
		},
		async (request, reply) => {
			const { headers, userId, permissions, ip } = request;
			const canUpload =
				userId === undefined ? await getSetting('anonymousUploadsEnabled') : permissions?.canUploadFiles;
			if (!canUpload) {
				return reply.status(401).send({ message: 'Unauthorized' });
			}

			const folderUuid = headers['chibi-folder-uuid'];
			const tagUuid = headers['chibi-tag-uuid'];
			let folderId: number | undefined;
			let tagId: number | undefined;
			try {
				const targets = await resolveUploadTargets({ folderUuid, tagUuid, userId });
				folderId = targets.folderId;
				tagId = targets.tagId;
			} catch (error) {
				if (error instanceof UploadTargetAccessError) {
					return reply.status(error.statusCode).send({ message: error.message });
				}
				throw error;
			}

			let tempPath: string | undefined;
			let originalFilename = '';
			let overrideName: string | undefined;
			const sourceFields: Record<string, unknown> = {};
			const seenSourceFields = new Set<string>();
			try {
				for await (const part of request.parts()) {
					if (part.type === 'file') {
						if (tempPath) {
							part.file.resume();
							await unlink(tempPath);
							return await reply.status(400).send({ message: 'Upload exactly one file' });
						}
						tempPath = `../../uploads/tmp/${ulid()}`;
						originalFilename = part.filename;
						await pipeline(part.file, createWriteStream(tempPath, { flags: 'wx' }));
						if (part.file.truncated) {
							await unlink(tempPath);
							return await reply.status(413).send({ message: 'File is too large' });
						}
					} else if (Object.hasOwn(sourceMetadataInputSchema.shape, part.fieldname)) {
						if (seenSourceFields.has(part.fieldname) || part.valueTruncated) {
							if (tempPath) await unlink(tempPath);
							return await reply.status(400).send({ message: `Invalid or repeated source field: ${part.fieldname}` });
						}
						sourceFields[part.fieldname] = part.value;
						seenSourceFields.add(part.fieldname);
					} else if (part.fieldname === 'name' && typeof part.value === 'string') {
						overrideName = part.value;
					}
				}
			} catch (error) {
				if (tempPath) await unlink(tempPath).catch(() => {});
				throw error;
			}

			if (!tempPath) {
				return reply.status(400).send({ message: 'Missing file' });
			}
			const sourceMetadata = sourceMetadataInputSchema.safeParse(sourceFields);
			if (!sourceMetadata.success) {
				await unlink(tempPath);
				return reply
					.status(400)
					.send({ message: sourceMetadata.error.issues[0]?.message ?? 'Invalid source metadata' });
			}
			originalFilename = overrideName ?? originalFilename;

			let result;
			try {
				result = await finalizeUpload({
					tempFilePath: tempPath,
					...sourceMetadata.data,
					originalFilename,
					folderId,
					tagId,
					userId,
					ip,
				});
			} catch (error) {
				if (error instanceof UploadPolicyError || error instanceof UploadTargetAccessError) {
					return reply.status(error.statusCode).send({ message: error.message });
				}
				throw error;
			}

			if (result.isDuplicate) {
				return reply.status(200).send({ uuid: result.uuid, identifier: result.identifier, filename: result.filename });
			}

			await invalidateUploadCompletionCache({ folderUuid, tagUuid, userId });
			if (result.inserted) {
				schedulePostProcessing({
					inserted: result.inserted,
					fileType: result.fileType,
					filename: result.filename,
					identifier: result.identifier,
					userId,
					uuid: result.uuid,
				});
			}

			return reply.status(201).send({ uuid: result.uuid, identifier: result.identifier, filename: result.filename });
		},
	);
};

export default route;
