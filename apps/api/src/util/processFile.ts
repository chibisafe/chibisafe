import { createReadStream, createWriteStream } from 'node:fs';
import { rm, stat, unlink } from 'node:fs/promises';
import { extname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { and, eq, sql } from 'drizzle-orm';
import type { FileTypeResult } from 'file-type';
import { fileTypeFromFile } from 'file-type';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { chunkFiles, fileExifMetadata, fileGPSMetadata, fileMetadata, files, mediaCleanup } from '@/db/schema/files.ts';
import { folders, filesToFolders, usersToFolders } from '@/db/schema/folders.ts';
import { filesToTags, tags } from '@/db/schema/tags.ts';
import { users } from '@/db/schema/users.ts';
import { enqueueWebhook } from '@/services/webhooks.ts';
import { getUserAuthorization } from '@/util/authz.ts';
import { bumpRevision, getFilesRevisionKey, getFoldersRevisionKey, getTagsRevisionKey } from '@/util/cache.ts';
import { exifTool } from '@/util/exifTool.ts';
import { moveStoredFile, stageStoredFile, unlinkIfExists } from '@/util/fileStorage.ts';
import { generateIdentifier } from '@/util/generateIdentifier.ts';
import { generateThumbnails } from '@/util/generateThumbnails.ts';
import { hashFile } from '@/util/hashFile.ts';
import { lowercaseUrlAlphabet } from '@/util/nanoidLowercaseUrlAlphabet.ts';
import { isS3Path, uploadS3File } from '@/util/s3Storage.ts';
import { emitServerEvent } from '@/util/serverEvents.ts';
import { getSetting } from '@/util/settings.ts';
import { createTaskLimiter } from '@/util/taskLimiter.ts';
import { invalidateUploadCompletionCache } from '@/util/uploadCache.ts';
import { uploadReservations } from '@/util/uploadReservations.ts';
import { reserveStoredPath } from '@/util/uploadStorageSettings.ts';

const acquirePostProcessing = createTaskLimiter({ concurrency: 2, maxQueued: 32 });

export class UploadTargetAccessError extends Error {
	public statusCode: 400 | 404;

	public constructor(message: string, statusCode: 400 | 404) {
		super(message);
		this.name = 'UploadTargetAccessError';
		this.statusCode = statusCode;
	}
}

export class UploadPolicyError extends Error {
	public statusCode: 400 | 413;

	public constructor(message: string, statusCode: 400 | 413) {
		super(message);
		this.name = 'UploadPolicyError';
		this.statusCode = statusCode;
	}
}

export async function resolveUploadTargets({
	folderUuid,
	tagUuid,
	userId,
}: {
	readonly folderUuid?: string | undefined;
	readonly tagUuid?: string | undefined;
	readonly userId?: number | undefined;
}) {
	if (!userId && (folderUuid || tagUuid)) {
		throw new UploadTargetAccessError('Anonymous uploads cannot target folders or tags', 400);
	}

	const folder = folderUuid
		? db
				.select({ id: folders.id })
				.from(usersToFolders)
				.innerJoin(folders, eq(folders.id, usersToFolders.folder_id))
				.where(and(eq(usersToFolders.user_id, userId!), eq(folders.uuid, folderUuid)))
				.get()
		: undefined;

	if (folderUuid && !folder) {
		throw new UploadTargetAccessError('Folder not found', 404);
	}

	const tag = tagUuid
		? db
				.select({ id: tags.id })
				.from(tags)
				.where(and(eq(tags.user_id, userId!), eq(tags.uuid, tagUuid)))
				.get()
		: undefined;

	if (tagUuid && !tag) {
		throw new UploadTargetAccessError('Tag not found', 404);
	}

	return {
		folderId: folder?.id,
		tagId: tag?.id,
	};
}

export async function validateUploadPolicy({
	filePath,
	originalFilename,
	declaredSize,
}: {
	readonly declaredSize?: number | undefined;
	readonly filePath: string;
	readonly originalFilename: string;
}): Promise<number> {
	const disallowedExtensions: readonly string[] = await getSetting('uploadDisallowedFileExtensions');
	const disallowNoExtension = await getSetting('uploadDisallowNoFileExtension');
	const fileExtension = extname(originalFilename).toLowerCase().slice(1);

	if (!fileExtension && disallowNoExtension) {
		throw new UploadPolicyError('Files without extensions are not allowed', 400);
	}

	if (fileExtension && disallowedExtensions.includes(fileExtension)) {
		throw new UploadPolicyError(`File extension .${fileExtension} is not allowed`, 400);
	}

	const { size: actualSize } = await stat(filePath);
	const maxSize = await getSetting('uploadMaxSize');

	if (actualSize > maxSize) {
		throw new UploadPolicyError(`File size exceeds maximum allowed size of ${maxSize} bytes`, 413);
	}

	if (declaredSize !== undefined && actualSize !== declaredSize) {
		throw new UploadPolicyError(
			`Assembled file size (${actualSize} bytes) does not match declared size (${declaredSize} bytes)`,
			400,
		);
	}
	return actualSize;
}

export async function assembleChunks({
	uuid,
	startIndex,
	endIndex,
}: {
	readonly endIndex: number;
	readonly startIndex: number;
	readonly uuid: string;
}): Promise<string> {
	const combinedPath = `../../uploads/chunks/${uuid}/assembled.tmp`;
	async function* readChunks() {
		for (let index = startIndex; index <= endIndex; index++) {
			yield* createReadStream(`../../uploads/chunks/${uuid}/${index}`);
		}
	}

	try {
		await pipeline(readChunks(), createWriteStream(combinedPath));
	} catch (error) {
		await unlinkIfExists(combinedPath).catch(() => {});
		throw error;
	}

	return combinedPath;
}

export async function cleanupChunks(uuid: string): Promise<void> {
	await rm(`../../uploads/chunks/${uuid}`, { recursive: true, force: true });
	db.delete(chunkFiles).where(eq(chunkFiles.uuid, uuid)).run();
}

export type FinalizeUploadResult =
	| { isDuplicate: true; uuid: string; identifier: string; filename: string }
	| {
			isDuplicate: false;
			uuid: string;
			identifier: string;
			filename: string;
			inserted: { fileId: number; fileMetadataId?: number } | undefined;
			fileType?: FileTypeResult;
	  };

export async function finalizeUpload({
	tempFilePath,
	storedS3Path,
	originalFilename,
	source,
	sourceCreator,
	sourceCreatorUrl,
	sourceTitle,
	sourceNotes,
	sourcePublishedDate,
	folderId,
	tagId,
	userId,
	ip,
	declaredSize,
	sessionUuid,
	notify,
}: {
	readonly notify?: typeof enqueueWebhook | undefined;
	readonly sessionUuid?: string | undefined;
	readonly source?: string | null | undefined;
	readonly sourceCreator?: string | null | undefined;
	readonly sourceCreatorUrl?: string | null | undefined;
	readonly sourceTitle?: string | null | undefined;
	readonly sourceNotes?: string | null | undefined;
	readonly sourcePublishedDate?: string | null | undefined;
	readonly declaredSize?: number | undefined;
	readonly folderId?: number | undefined;
	readonly ip?: string | undefined;
	readonly originalFilename: string;
	readonly tagId?: number | undefined;
	readonly tempFilePath: string;
	readonly storedS3Path?: string | undefined;
	readonly userId?: number | undefined;
}): Promise<FinalizeUploadResult> {
	let fileSize: number;
	try {
		fileSize = await validateUploadPolicy({ filePath: tempFilePath, originalFilename, declaredSize });
	} catch (error) {
		await unlink(tempFilePath).catch(() => {});
		throw error;
	}

	try {
		const { hash, dbFile } = await hashFile({ file: createReadStream(tempFilePath), userId });
		if (dbFile) {
			if (
				userId !== undefined &&
				(source || sourceCreator || sourceCreatorUrl || sourceTitle || sourceNotes || sourcePublishedDate)
			) {
				const updated = db
					.update(fileMetadata)
					.set({
						source: sql`coalesce(${fileMetadata.source}, ${source ?? null})`,
						source_creator: sql`coalesce(${fileMetadata.source_creator}, ${sourceCreator ?? null})`,
						source_creator_url: sql`coalesce(${fileMetadata.source_creator_url}, ${sourceCreatorUrl ?? null})`,
						source_title: sql`coalesce(${fileMetadata.source_title}, ${sourceTitle ?? null})`,
						source_notes: sql`coalesce(${fileMetadata.source_notes}, ${sourceNotes ?? null})`,
						source_published_date: sql`coalesce(${fileMetadata.source_published_date}, ${sourcePublishedDate ?? null})`,
					})
					.where(eq(fileMetadata.file_id, dbFile.id))
					.run();
				if (updated.changes) await invalidateUploadCompletionCache({ userId });
			}
			return { isDuplicate: true, uuid: dbFile.uuid, identifier: dbFile.identifier, filename: dbFile.filename };
		}

		const identifierLength = await getSetting('fileIdentifierLength');

		const uuid = ulid();
		const identifier =
			process.platform === 'win32'
				? generateIdentifier({ length: identifierLength, customAlphabet: lowercaseUrlAlphabet })
				: generateIdentifier({ length: identifierLength });
		const fileType = await fileTypeFromFile(tempFilePath);
		const originalExtension = extname(originalFilename);
		const fileExtension = /^\.[A-Za-z0-9]+$/.test(originalExtension)
			? originalExtension
			: fileType?.ext
				? `.${fileType.ext}`
				: '';
		const filename = `${identifier}${fileExtension}`;

		using destination = reserveStoredPath(uuid, filename);
		const storedPath = storedS3Path ?? destination.path;
		const remote = isS3Path(storedPath);
		if (!remote) await moveStoredFile(tempFilePath, `../../${storedPath}`);
		let inserted: ReturnType<typeof insertFile>;
		try {
			if (remote && !storedS3Path)
				await uploadS3File({ source: tempFilePath, destination: storedPath, size: fileSize });
			inserted = insertFile({
				sessionUuid,
				notify,
				folderId,
				tagId,
				fileType,
				userId,
				uuid,
				identifier,
				filename,
				storedPath,
				originalFilename,
				fileSize,
				hash,
				requestIP: ip,
				source,
				sourceCreator,
				sourceCreatorUrl,
				sourceTitle,
				sourceNotes,
				sourcePublishedDate,
			});
		} catch (error) {
			if (remote && !storedS3Path) db.insert(mediaCleanup).values({ path: storedPath }).onConflictDoNothing().run();
			if (!remote) await unlinkIfExists(`../../${storedPath}`);
			throw error;
		}

		return { isDuplicate: false, uuid, identifier, filename, inserted, fileType };
	} finally {
		await unlinkIfExists(tempFilePath);
	}
}

export function schedulePostProcessing({
	inserted,
	fileType,
	filename,
	identifier,
	userId,
	uuid,
}: {
	readonly fileType?: FileTypeResult | undefined;
	readonly filename: string;
	readonly identifier: string;
	readonly inserted: { fileId: number; fileMetadataId?: number };
	readonly userId?: number | undefined;
	readonly uuid: string;
}) {
	(async () => {
		try {
			await postProcessFile({
				fileId: inserted.fileId,
				fileMetadataId: inserted.fileMetadataId,
				fileType,
				filename,
				identifier,
				userId,
				uuid,
			});
		} catch (error) {
			console.error('Failed to post-process file', error);
		}
	})();
}

export function insertFile({
	sessionUuid,
	notify = enqueueWebhook,
	folderId,
	tagId,
	fileType,
	userId,
	uuid,
	identifier,
	filename,
	storedPath = `uploads/${filename}`,
	originalFilename,
	fileSize,
	hash,
	requestIP,
	source,
	sourceCreator,
	sourceCreatorUrl,
	sourceTitle,
	sourceNotes,
	sourcePublishedDate,
}: {
	readonly notify?: typeof enqueueWebhook | undefined;
	readonly sessionUuid?: string | undefined;
	readonly fileSize: number;
	readonly fileType?: FileTypeResult | undefined;
	readonly filename: string;
	readonly storedPath?: string | undefined;
	readonly folderId?: number | undefined;
	readonly hash: string;
	readonly identifier: string;
	readonly originalFilename?: string | undefined;
	readonly requestIP?: string | undefined;
	readonly source?: string | null | undefined;
	readonly sourceCreator?: string | null | undefined;
	readonly sourceCreatorUrl?: string | null | undefined;
	readonly sourceTitle?: string | null | undefined;
	readonly sourceNotes?: string | null | undefined;
	readonly sourcePublishedDate?: string | null | undefined;
	readonly tagId?: number | undefined;
	readonly userId?: number | undefined;
	readonly uuid: string;
}) {
	return db.transaction(
		(tx) => {
			const storageQuota = userId === undefined ? -1 : getUserAuthorization(userId).storageQuota;
			if (userId !== undefined && storageQuota >= 0) {
				const used =
					tx
						.select({ bytes: sql<number>`COALESCE(SUM(${fileMetadata.size}), 0)` })
						.from(files)
						.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
						.where(eq(files.user_id, userId))
						.get()?.bytes ?? 0;
				if (used + uploadReservations(userId, sessionUuid).bytes + fileSize > storageQuota) {
					throw new UploadPolicyError(`Storage quota of ${storageQuota} bytes would be exceeded`, 413);
				}
				if (storageQuota > 0 && used < storageQuota * 0.9 && used + fileSize >= storageQuota * 0.9) {
					const owner = tx.select({ uuid: users.uuid }).from(users).where(eq(users.id, userId)).get();
					if (owner) notify('storage.threshold_reached', owner.uuid);
				}
			}
			const returningFile = tx
				.insert(files)
				.values({ user_id: userId ?? null, uuid, identifier, filename, path: storedPath })
				.returning({ id: files.id })
				.get();

			if (returningFile) {
				const returningFileMetadata = tx
					.insert(fileMetadata)
					.values({
						file_id: returningFile.id,
						uuid: ulid(),
						original_filename: originalFilename ?? filename ?? '',
						mime_type: fileType?.mime ?? null,
						processing_status:
							fileType?.mime.startsWith('image/') || fileType?.mime.startsWith('video/') ? 'pending' : 'skipped',
						size: fileSize,
						hash,
						ip: requestIP ?? null,
						source: source ?? null,
						source_creator: sourceCreator ?? null,
						source_creator_url: sourceCreatorUrl ?? null,
						source_title: sourceTitle ?? null,
						source_notes: sourceNotes ?? null,
						source_published_date: sourcePublishedDate ?? null,
					})
					.returning({ id: fileMetadata.id })
					.get();

				if (folderId !== undefined) {
					const membership =
						userId === undefined
							? undefined
							: tx
									.select({ folderId: usersToFolders.folder_id })
									.from(usersToFolders)
									.where(and(eq(usersToFolders.folder_id, folderId), eq(usersToFolders.user_id, userId)))
									.get();
					if (!membership) throw new UploadTargetAccessError('Folder not found', 404);
					tx.insert(filesToFolders).values({ file_id: returningFile.id, folder_id: folderId }).run();
					tx.update(folders).set({ updated_at: new Date() }).where(eq(folders.id, folderId)).run();
				}

				if (tagId) {
					tx.insert(filesToTags).values({ file_id: returningFile.id, tag_id: tagId }).run();
					tx.update(tags).set({ updated_at: new Date() }).where(eq(tags.id, tagId)).run();
				}

				notify('file.uploaded', uuid);
				return { fileId: returningFile.id, fileMetadataId: returningFileMetadata?.id };
			}

			tx.rollback();
			return undefined;
		},
		{ behavior: 'immediate' },
	);
}

export async function postProcessFile({
	fileId,
	fileMetadataId,
	fileType,
	filename,
	identifier,
	userId,
	uuid,
}: {
	readonly fileId: number;
	readonly fileMetadataId?: number | undefined;
	readonly fileType?: FileTypeResult | undefined;
	readonly filename: string;
	readonly identifier: string;
	readonly userId?: number | undefined;
	readonly uuid: string;
}) {
	const isImageFile = fileType?.mime.startsWith('image/');
	const isVideoFile = fileType?.mime.startsWith('video/');

	try {
		using _slot = await acquirePostProcessing();
		const storedPath =
			isImageFile || isVideoFile
				? db.select({ path: files.path }).from(files).where(eq(files.id, fileId)).get()?.path
				: undefined;
		if ((isImageFile || isVideoFile) && !storedPath) return;
		await using staged = storedPath ? await stageStoredFile(storedPath) : undefined;
		if (staged && fileMetadataId) {
			try {
				const exifData = await exifTool.read(staged.path);

				const exposureProgram = exifData.ExposureProgram === undefined ? null : String(exifData.ExposureProgram);
				const flash = exifData.Flash === undefined ? null : String(exifData.Flash);
				const whiteBalance = exifData.WhiteBalance === undefined ? null : String(exifData.WhiteBalance);
				const latitude = typeof exifData.GPSLatitude === 'number' ? exifData.GPSLatitude : Number(exifData.GPSLatitude);
				const longitude =
					typeof exifData.GPSLongitude === 'number' ? exifData.GPSLongitude : Number(exifData.GPSLongitude);

				db.transaction((tx) => {
					tx.delete(fileExifMetadata).where(eq(fileExifMetadata.file_id, fileId)).run();
					tx.delete(fileGPSMetadata).where(eq(fileGPSMetadata.file_id, fileId)).run();
					tx.update(fileMetadata)
						.set({
							original_width: exifData.ImageWidth ?? exifData.ExifImageWidth ?? null,
							original_height: exifData.ImageHeight ?? exifData.ExifImageHeight ?? null,
						})
						.where(eq(fileMetadata.id, fileMetadataId))
						.run();

					if (exifData.Make) {
						const fileExifMetadataInsert: typeof fileExifMetadata.$inferInsert = {
							file_id: fileId,
							uuid: ulid(),
							make: exifData.Make ?? null,
							model: exifData.Model ?? null,
							orientation: exifData.Orientation ?? null,
							exposure_time: exifData.ExposureTime ?? null,
							f_number: exifData.FNumber ?? null,
							exposure_program: exposureProgram,
							iso: exifData.ISO ?? null,
							shutter_speed: exifData.ShutterSpeed ?? null,
							aperture: exifData.Aperture ?? null,
							flash,
							focal_length: exifData.FocalLength ?? null,
							focal_length_35mm: exifData.FocalLengthIn35mmFormat ?? null,
							exposure_mode: exifData.ExposureMode ?? null,
							white_balance: whiteBalance,
							lens_info: exifData.LensInfo ?? null,
							lens_model: exifData.LensModel ?? null,
							megapixels: exifData.Megapixels ?? null,
							fov: exifData.FOV ?? null,
						};

						tx.insert(fileExifMetadata).values(fileExifMetadataInsert).run();
					}

					if (
						exifData.GPSLatitude !== null &&
						exifData.GPSLatitude !== undefined &&
						exifData.GPSLongitude !== null &&
						exifData.GPSLongitude !== undefined &&
						Number.isFinite(latitude) &&
						Number.isFinite(longitude)
					) {
						const fileGPSMetadataInsert: typeof fileGPSMetadata.$inferInsert = {
							file_id: fileId,
							uuid: ulid(),
							altitude: exifData.GPSAltitude ?? null,
							latitude,
							longitude,
						};

						tx.insert(fileGPSMetadata).values(fileGPSMetadataInsert).run();
					}
				});
			} catch (error) {
				console.error('Failed to read exif tags', error);
			}
		}

		const shouldGenerate = (isImageFile || isVideoFile) && (await getSetting('thumbnailGenerationEnabled'));
		const generated = await generateThumbnails({
			mimeType: fileType?.mime,
			filename,
			identifier,
			fileMetadataId,
			inputPath: staged?.path,
		});
		if (userId) {
			await bumpRevision(getFilesRevisionKey(userId), getFoldersRevisionKey(userId), getTagsRevisionKey(userId));
		}

		if (shouldGenerate && !generated) throw new Error('Thumbnail generation failed');

		if (userId) {
			emitServerEvent(userId, 'file.postProcessing.completed', { uuid, identifier, filename });
		}
	} catch (error) {
		if (fileMetadataId)
			db.update(fileMetadata).set({ processing_status: 'failed' }).where(eq(fileMetadata.id, fileMetadataId)).run();
		enqueueWebhook('file.processing_failed', uuid);
		if (userId) {
			emitServerEvent(userId, 'file.postProcessing.failed', { uuid, identifier, filename });
		}

		throw error;
	}
}
