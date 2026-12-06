import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { and, count, eq, gt, inArray, isNull, lt } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { chunkFiles, uploadSessions } from '@/db/schema/files.ts';
import { authMiddleware } from '@/middlewares/auth.ts';
import { cronMiddleware } from '@/middlewares/cron.ts';
import { ipBanMiddleware } from '@/middlewares/ipBan.ts';
import { badRequestSchema, internalServerErrorSchema, notFoundSchema, unauthorizedSchema } from '@/schemas/error.ts';
import {
	createUploadSessionBodySchema,
	createUploadSessionResponseSchema,
	getUploadSessionResponseSchema,
	uploadSessionChunkBodySchema,
	uploadSessionChunkParamsSchema,
	uploadSessionHeadersSchema,
	uploadSessionParamsSchema,
} from '@/schemas/uploadSessions.ts';
import { noContentResponse } from '@/schemas/zod.ts';
import { getUserAuthorization } from '@/util/authz.ts';
import { applyPrivateNoStoreHeaders } from '@/util/cache.ts';
import { moveStoredFile, unlinkIfExists } from '@/util/fileStorage.ts';
import { multipartValidatorCompiler } from '@/util/multipartValidator.ts';
import {
	assembleChunks,
	cleanupChunks,
	finalizeUpload,
	resolveUploadTargets,
	schedulePostProcessing,
	UploadTargetAccessError,
} from '@/util/processFile.ts';
import { emitServerEvent } from '@/util/serverEvents.ts';
import { getSetting } from '@/util/settings.ts';
import { invalidateUploadCompletionCache, logUploadCompletionCacheInvalidationError } from '@/util/uploadCache.ts';
import { uploadReservations } from '@/util/uploadReservations.ts';
import { getUserFileStats } from '@/util/userFileStats.ts';

const SESSION_TTL_MS = 24 * 60 * 60 * 1_000; // 24 hours
const MAX_CHUNK_SIZE = 90 * 1_024 * 1_024;

const hashSessionToken = (token: string) => createHash('sha256').update(token).digest('hex');

function findSession(uuid: string, request: FastifyRequest) {
	const token = request.headers['x-upload-session-token'];
	const owner = request.userId
		? eq(uploadSessions.user_id, request.userId)
		: typeof token === 'string'
			? and(
					isNull(uploadSessions.user_id),
					eq(uploadSessions.anonymous_token_hash, hashSessionToken(token)),
					gt(uploadSessions.expires_at, new Date()),
				)
			: null;
	if (!owner) return undefined;
	return db
		.select()
		.from(uploadSessions)
		.where(and(eq(uploadSessions.uuid, uuid), owner))
		.get();
}

async function canUpload({ userId, permissions }: FastifyRequest) {
	return userId ? Boolean(permissions?.canUploadFiles) : getSetting('anonymousUploadsEnabled');
}

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	const writing = new Set<string>();
	await app.register(ipBanMiddleware);
	await app.register(authMiddleware, { passThrough: true });

	await app.register(cronMiddleware, {
		name: 'cleanupExpiredUploadSessions',
		pattern: '0 * * * *',
		async run() {
			const now = new Date();
			db.update(uploadSessions)
				.set({ status: 'failed', updated_at: now })
				.where(and(lt(uploadSessions.expires_at, now), eq(uploadSessions.status, 'pending')))
				.run();
			await cleanFailedUploadSessions();
		},
	});

	app.post(
		'/api/v1/upload-sessions',
		{
			schema: {
				body: createUploadSessionBodySchema,
				response: {
					201: createUploadSessionResponseSchema,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Upload Sessions'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { userId } = request;
			const {
				filename,
				totalSize,
				chunkSize,
				folderUuid,
				tagUuid,
				source,
				sourceCreator,
				sourceCreatorUrl,
				sourceTitle,
				sourceNotes,
				sourcePublishedDate,
			} = request.body;
			if (!(await canUpload(request))) return reply.status(401).send({ message: 'Unauthorized' });
			if (chunkSize > MAX_CHUNK_SIZE)
				return reply.status(400).send({ message: 'Chunk size exceeds the maximum allowed size' });

			const maxSize = await getSetting('uploadMaxSize');
			if (totalSize > maxSize) {
				return reply.status(400).send({ message: `File size exceeds maximum allowed size of ${maxSize} bytes` });
			}

			const disallowedExtensions: readonly string[] = await getSetting('uploadDisallowedFileExtensions');
			const disallowNoExtension = await getSetting('uploadDisallowNoFileExtension');
			const fileExtension = extname(filename).toLowerCase().slice(1); // Remove leading dot
			if (!fileExtension && disallowNoExtension) {
				return reply.status(400).send({ message: 'Files without extensions are not allowed' });
			}

			if (fileExtension && disallowedExtensions.includes(fileExtension)) {
				return reply.status(400).send({ message: `File extension .${fileExtension} is not allowed` });
			}

			try {
				await resolveUploadTargets({ folderUuid, tagUuid, userId });
			} catch (error) {
				if (error instanceof UploadTargetAccessError) {
					return reply.status(error.statusCode).send({ message: error.message });
				}

				throw error;
			}

			const totalChunks = Math.ceil(totalSize / chunkSize);
			if (totalChunks > 10_000) return reply.status(400).send({ message: 'Too many chunks' });
			const sessionUuid = ulid();
			const sessionToken = userId ? undefined : randomBytes(32).toString('hex');
			const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

			const reserved = db.transaction(
				(tx) => {
					const owner = uploadReservations(userId ?? null);
					const global = uploadReservations();
					const quota = userId ? getUserAuthorization(userId).storageQuota : -1;
					if (
						owner.sessions >= 8 ||
						global.sessions >= 64 ||
						global.bytes + totalSize > maxSize * 8 ||
						(userId && quota >= 0 && getUserFileStats(userId).storageQuotaUsed + owner.bytes + totalSize > quota)
					)
						return false;
					tx.insert(uploadSessions)
						.values({
							uuid: sessionUuid,
							user_id: userId ?? null,
							anonymous_token_hash: sessionToken ? hashSessionToken(sessionToken) : null,
							original_filename: filename,
							source,
							source_creator: sourceCreator,
							source_creator_url: sourceCreatorUrl,
							source_title: sourceTitle,
							source_notes: sourceNotes,
							source_published_date: sourcePublishedDate,
							total_size: totalSize,
							chunk_size: chunkSize,
							total_chunks: totalChunks,
							folder_uuid: folderUuid ?? null,
							tag_uuid: tagUuid ?? null,
							status: 'pending',
							expires_at: expiresAt,
						})
						.run();

					return true;
				},
				{ behavior: 'immediate' },
			);
			if (!reserved) return reply.status(400).send({ message: 'Insufficient upload capacity or storage quota' });
			try {
				await mkdir(`../../uploads/chunks/${sessionUuid}`, { recursive: true });
			} catch (error) {
				db.delete(uploadSessions).where(eq(uploadSessions.uuid, sessionUuid)).run();
				throw error;
			}

			applyPrivateNoStoreHeaders(reply);
			return reply.status(201).send({
				sessionUuid,
				sessionToken,
				totalChunks,
				expiresAt: expiresAt.toISOString(),
			});
		},
	);

	app.get(
		'/api/v1/upload-sessions/:uuid',
		{
			schema: {
				params: uploadSessionParamsSchema,
				headers: uploadSessionHeadersSchema,
				response: {
					200: getUploadSessionResponseSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Upload Sessions'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			applyPrivateNoStoreHeaders(reply);
			const { uuid } = request.params;
			const session = findSession(uuid, request);

			if (!session) {
				return reply.status(404).send({ message: 'Upload session not found' });
			}

			const chunks = db.select({ index: chunkFiles.index }).from(chunkFiles).where(eq(chunkFiles.uuid, uuid)).all();

			const receivedChunks = chunks.map((c) => c.index).sort((a, b) => a - b);

			return reply.status(200).send({
				sessionUuid: session.uuid,
				status: session.status,
				totalChunks: session.total_chunks,
				receivedChunks,
				expiresAt: session.expires_at.toISOString(),
				result: session.result ?? undefined,
			});
		},
	);

	app.put(
		'/api/v1/upload-sessions/:uuid/chunks/:index',
		{
			schema: {
				params: uploadSessionChunkParamsSchema,
				headers: uploadSessionHeadersSchema,
				body: uploadSessionChunkBodySchema,
				response: {
					204: noContentResponse,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					413: badRequestSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Upload Sessions'],
			} satisfies FastifyZodOpenApiSchema,
			validatorCompiler: multipartValidatorCompiler,
		},
		async (request, reply) => {
			const { uuid, index } = request.params;
			const { userId, ip } = request;
			if (!(await canUpload(request))) return reply.status(401).send({ message: 'Unauthorized' });

			const session = findSession(uuid, request);

			if (!session) {
				return reply.status(404).send({ message: 'Upload session not found' });
			}

			if (session.status !== 'pending') {
				return reply.status(400).send({ message: `Session is ${session.status}, cannot accept chunks` });
			}

			if (session.expires_at < new Date()) {
				return reply.status(400).send({ message: 'Upload session has expired' });
			}

			if (index < 0 || index >= session.total_chunks) {
				return reply.status(400).send({
					message: `Chunk index ${index} out of range [0, ${session.total_chunks - 1}]`,
				});
			}

			const chunkPath = `../../uploads/chunks/${uuid}/${index}`;
			const temporaryChunkPath = `../../uploads/chunks/${uuid}/${index}.${ulid()}.tmp`;
			if (
				db
					.select({ index: chunkFiles.index })
					.from(chunkFiles)
					.where(and(eq(chunkFiles.uuid, uuid), eq(chunkFiles.index, index)))
					.get()
			) {
				return reply.status(400).send({ message: 'Chunk already uploaded' });
			}
			if (writing.has(chunkPath) || writing.size >= 32)
				return reply.status(400).send({ message: 'Chunk writer busy. Retry later.' });
			writing.add(chunkPath);
			const expectedSize =
				index === session.total_chunks - 1 ? session.total_size - index * session.chunk_size : session.chunk_size;
			let receivedFile = false;
			try {
				const parts = request.parts({ limits: { fileSize: expectedSize + 1 } });
				for await (const part of parts) {
					if (part.type === 'file') {
						if (part.fieldname !== 'file' || receivedFile) {
							part.file.resume();
							return await reply.status(400).send({ message: 'Expected exactly one file chunk' });
						}
						receivedFile = true;
						await pipeline(part.file, createWriteStream(temporaryChunkPath, { flags: 'wx' }));
						if (part.file.truncated) {
							return await reply.status(413).send({ message: 'Chunk is too large' });
						}
					}
				}
				if (!receivedFile) return await reply.status(400).send({ message: 'Missing file chunk' });

				const { size: chunkActualSize } = await stat(temporaryChunkPath);

				if (chunkActualSize !== expectedSize) {
					return await reply.status(400).send({
						message: `Chunk size (${chunkActualSize} bytes) does not match expected size (${expectedSize} bytes)`,
					});
				}
				try {
					await moveStoredFile(temporaryChunkPath, chunkPath);
				} catch (error) {
					if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
						return await reply.status(400).send({ message: 'Chunk already uploaded' });
					}
					throw error;
				}
			} finally {
				writing.delete(chunkPath);
				await unlinkIfExists(temporaryChunkPath);
			}

			try {
				const accepted = db.transaction((tx) => {
					const current = tx
						.select({ status: uploadSessions.status })
						.from(uploadSessions)
						.where(and(eq(uploadSessions.uuid, uuid), gt(uploadSessions.expires_at, new Date())))
						.get();
					if (current?.status !== 'pending') return false;
					tx.insert(chunkFiles)
						.values({ uuid, index, path: `uploads/chunks/${uuid}/${index}` })
						.onConflictDoNothing()
						.run();
					return true;
				});
				if (!accepted) {
					await unlinkIfExists(chunkPath);
					return await reply.status(400).send({ message: 'Upload session no longer accepts chunks' });
				}
			} catch (error) {
				await unlinkIfExists(chunkPath);
				throw error;
			}

			db.update(uploadSessions).set({ updated_at: new Date() }).where(eq(uploadSessions.uuid, uuid)).run();

			const receivedCount =
				db.select({ count: count() }).from(chunkFiles).where(eq(chunkFiles.uuid, uuid)).get()?.count ?? 0;

			if (receivedCount >= session.total_chunks) {
				const updated = db
					.update(uploadSessions)
					.set({ status: 'assembling', updated_at: new Date() })
					.where(and(eq(uploadSessions.uuid, uuid), eq(uploadSessions.status, 'pending')))
					.run();

				if (updated.changes > 0) {
					if (userId) {
						emitServerEvent(userId, 'upload.session.assembling', { sessionUuid: uuid });
					}

					(async () => {
						try {
							await assembleAndFinalize({
								session,
								userId,
								ip,
							});
						} catch (error) {
							console.error('Failed to assemble upload session', error);
							db.update(uploadSessions)
								.set({ status: 'failed', updated_at: new Date() })
								.where(eq(uploadSessions.uuid, uuid))
								.run();
							if (userId) {
								emitServerEvent(userId, 'upload.session.failed', {
									sessionUuid: uuid,
									error: error instanceof Error ? error.message : 'Assembly failed',
								});
							}
						}
					})();
				}
			}

			return reply.status(204).send();
		},
	);

	app.delete(
		'/api/v1/upload-sessions/:uuid',
		{
			schema: {
				params: uploadSessionParamsSchema,
				headers: uploadSessionHeadersSchema,
				response: {
					204: noContentResponse,
					400: badRequestSchema,
					401: unauthorizedSchema,
					404: notFoundSchema,
					500: internalServerErrorSchema,
				},
				tags: ['Upload Sessions'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			const { uuid } = request.params;
			const session = findSession(uuid, request);

			if (!session) {
				return reply.status(404).send({ message: 'Upload session not found' });
			}

			const canceled = db
				.update(uploadSessions)
				.set({ status: 'failed', updated_at: new Date() })
				.where(and(eq(uploadSessions.id, session.id), inArray(uploadSessions.status, ['pending', 'failed', 'expired'])))
				.run();
			if (!canceled.changes) {
				return reply.status(400).send({ message: 'Upload is already processing or completed and cannot be canceled' });
			}
			await cleanupChunks(uuid);
			db.delete(uploadSessions).where(eq(uploadSessions.uuid, uuid)).run();

			return reply.status(204).send();
		},
	);
};

export async function cleanFailedUploadSessions() {
	const failed = db
		.select({ uuid: uploadSessions.uuid })
		.from(uploadSessions)
		.where(eq(uploadSessions.status, 'failed'))
		.all();
	for (const { uuid } of failed) {
		try {
			await cleanupChunks(uuid);
			db.update(uploadSessions)
				.set({ status: 'expired', updated_at: new Date() })
				.where(and(eq(uploadSessions.uuid, uuid), eq(uploadSessions.status, 'failed')))
				.run();
		} catch (error) {
			console.error('Upload staging cleanup deferred', (error as NodeJS.ErrnoException).code);
		}
	}
}

async function assembleAndFinalize({
	session,
	userId,
	ip,
}: {
	readonly ip?: string;
	readonly session: typeof uploadSessions.$inferSelect;
	readonly userId?: number;
}) {
	const sessionUuid = session.uuid;

	const combinedPath = await assembleChunks({
		uuid: sessionUuid,
		startIndex: 0,
		endIndex: session.total_chunks - 1,
	});

	const { folderId, tagId } = await resolveUploadTargets({
		folderUuid: session.folder_uuid ?? undefined,
		tagUuid: session.tag_uuid ?? undefined,
		userId,
	});

	const result = await finalizeUpload({
		tempFilePath: combinedPath,
		originalFilename: session.original_filename,
		source: session.source,
		sourceCreator: session.source_creator,
		sourceCreatorUrl: session.source_creator_url,
		sourceTitle: session.source_title,
		sourceNotes: session.source_notes,
		sourcePublishedDate: session.source_published_date,
		folderId,
		tagId,
		userId,
		ip,
		declaredSize: session.total_size,
		sessionUuid,
	});

	await cleanupChunks(sessionUuid);
	if (!result.isDuplicate) {
		await invalidateUploadCompletionCache(
			{
				folderUuid: session.folder_uuid,
				sessionUuid,
				tagUuid: session.tag_uuid,
				userId,
			},
			{
				onError: logUploadCompletionCacheInvalidationError,
			},
		);
	}

	db.update(uploadSessions)
		.set({
			status: 'completed',
			result: { uuid: result.uuid, identifier: result.identifier, filename: result.filename },
			updated_at: new Date(),
		})
		.where(eq(uploadSessions.uuid, sessionUuid))
		.run();

	if (userId) {
		emitServerEvent(userId, 'upload.session.completed', {
			sessionUuid,
			fileUuid: result.uuid,
			identifier: result.identifier,
			filename: result.filename,
		});
	}

	if (!result.isDuplicate && result.inserted) {
		schedulePostProcessing({
			inserted: result.inserted,
			fileType: result.fileType,
			filename: result.filename,
			identifier: result.identifier,
			userId,
			uuid: result.uuid,
		});
	}
}

export default route;
