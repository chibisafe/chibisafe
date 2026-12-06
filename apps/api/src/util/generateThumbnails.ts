import { renameSync } from 'node:fs';
import { mkdtempDisposable, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { fileMetadata, files, mediaCleanup } from '@/db/schema/files.ts';
import { logger } from '@/logger.ts';
import { exifTool } from '@/util/exifTool.ts';
import { stageStoredFile } from '@/util/fileStorage.ts';
import { getAvailableMediaPath, queuePendingS3Media } from '@/util/mediaAvailability.ts';
import { runFfmpeg } from '@/util/runFfmpeg.ts';
import { uploadS3File } from '@/util/s3Storage.ts';
import { getSetting } from '@/util/settings.ts';
import { createTaskLimiter, TaskLimitError } from '@/util/taskLimiter.ts';
import { getUploadStorageSettings } from '@/util/uploadStorageSettings.ts';

const acquireThumbnail = createTaskLimiter({ concurrency: 2, maxQueued: 32 });
const scale =
	'scale=320:320:force_original_aspect_ratio=decrease:flags=lanczos+accurate_rnd+full_chroma_int:out_range=pc';

async function encodeThumbnail(
	inputPath: string,
	outputPath: string,
	format: 'webp' | 'webm',
	mimeType: string,
	fromVideo: boolean,
) {
	const video = format === 'webm';
	const { exitCode } = await runFfmpeg({
		inputPath,
		mimeType,
		outputArgs: [
			...(video ? ['-t', '5', '-r', '24'] : []),
			'-sws_flags',
			'accurate_rnd+full_chroma_int',
			'-vf',
			scale,
			...(video ? [] : ['-frames:v', '1']),
			...(fromVideo ? [] : ['-fps_mode', 'vfr', '-update', '1']),
			'-vcodec',
			video ? 'libvpx-vp9' : 'libwebp',
			'-lossless',
			'0',
			'-compression_level',
			'6',
			...(video ? ['-crf', '30', '-b:v', '0'] : ['-quality', '75']),
			'-an',
			'-sn',
			'-dn',
			outputPath,
		],
	});
	if (exitCode !== 0) throw new Error('Thumbnail encoder failed');
}

type ThumbnailOptions = {
	readonly fileMetadataId?: number | undefined;
	readonly filename: string;
	readonly identifier: string;
	readonly inputPath?: string | undefined;
	readonly mimeType: string | null | undefined;
};

async function generateThumbnailFiles({
	isVideoFile,
	filename,
	identifier,
	fileMetadataId,
	inputPath,
	mimeType,
}: ThumbnailOptions & { readonly inputPath: string; readonly mimeType: string; readonly isVideoFile: boolean }) {
	try {
		await using directory = await mkdtempDisposable('../../uploads/thumbnails/.preview-');
		const still = { format: 'webp', source: join(directory.path, `${identifier}.webp`) } as const;
		const motion = { format: 'webm', source: join(directory.path, `${identifier}.webm`) } as const;
		const previews = isVideoFile ? [motion, still] : [still];
		for (const { format, source } of previews) await encodeThumbnail(inputPath, source, format, mimeType, isVideoFile);
		if (fileMetadataId === undefined || !getAvailableMediaPath(filename)) return false;

		const exifData = await exifTool.read((isVideoFile ? motion : still).source);
		const { configuration } = getUploadStorageSettings();
		const version = ulid();
		const publish = (base: string | null, remotePaths: readonly string[]) =>
			db.transaction(
				(tx) => {
					if (!getAvailableMediaPath(filename)) return false;
					const updated = tx
						.update(fileMetadata)
						.set({
							uuid: version,
							thumbnail_width: exifData.ImageWidth ?? exifData.ExifImageWidth ?? null,
							thumbnail_height: exifData.ImageHeight ?? exifData.ExifImageHeight ?? null,
							s3_thumbnail_base: base,
						})
						.where(eq(fileMetadata.id, fileMetadataId))
						.run();
					if (!updated.changes) return false;

					if (base) {
						tx.delete(mediaCleanup).where(inArray(mediaCleanup.path, remotePaths)).run();
						tx.insert(mediaCleanup)
							.values(['webp', 'webm'].map((format) => ({ path: `uploads/thumbnails/${identifier}.${format}` })))
							.onConflictDoNothing()
							.run();
					} else {
						for (const { format, source } of previews) {
							renameSync(source, `../../uploads/thumbnails/${identifier}.${format}`);
						}
					}
					return true;
				},
				{ behavior: 'immediate' },
			);

		if (configuration.mode !== 's3' || !configuration.s3.storeThumbnails) return publish(null, []);

		const { prefix } = configuration.s3;
		const base = `s3/${prefix ? `${prefix}/` : ''}thumbnails/${identifier}/${version}`;
		const uploads = previews.map(({ format, source }) => ({ source, destination: `${base}.${format}` }));
		const paths = uploads.map(({ destination }) => destination);
		// Record cleanup before uploading so incomplete generations can be removed after a restart.
		using _pending = queuePendingS3Media(paths);
		for (const upload of uploads) {
			await uploadS3File({ ...upload, size: (await stat(upload.source)).size });
		}
		return publish(base, paths);
	} catch (error) {
		logger.error({ err: error, filename }, 'Failed to generate thumbnail');
		return false;
	}
}

const active = new Map<number, Promise<boolean>>();
export async function generateThumbnails(options: ThumbnailOptions): Promise<boolean> {
	const id = options.fileMetadataId;
	if (id !== undefined) {
		const running = active.get(id);
		if (running) return running;
	}
	const setStatus = (processing_status: typeof fileMetadata.$inferSelect.processing_status) => {
		if (id !== undefined) db.update(fileMetadata).set({ processing_status }).where(eq(fileMetadata.id, id)).run();
	};
	const work = (async () => {
		try {
			const enabled = await getSetting('thumbnailGenerationEnabled');
			const { mimeType } = options;
			const isVideoFile = mimeType?.startsWith('video/') ?? false;
			if (!mimeType || (!mimeType.startsWith('image/') && !isVideoFile) || !enabled) {
				setStatus('skipped');
				return false;
			}
			setStatus('pending');
			using _slot = await acquireThumbnail();
			let generated: boolean;
			if (options.inputPath) {
				generated = await generateThumbnailFiles({ ...options, mimeType, isVideoFile, inputPath: options.inputPath });
			} else {
				const stored = db.select({ path: files.path }).from(files).where(eq(files.filename, options.filename)).get();
				await using staged = await stageStoredFile(stored?.path ?? `uploads/${options.filename}`);
				generated = await generateThumbnailFiles({ ...options, mimeType, isVideoFile, inputPath: staged.path });
			}
			setStatus(generated ? 'completed' : 'failed');
			return generated;
		} catch (error) {
			setStatus('failed');
			if (error instanceof TaskLimitError) return false;
			throw error;
		} finally {
			if (id !== undefined) active.delete(id);
		}
	})();
	if (id !== undefined) active.set(id, work);
	return work;
}

// The API owns in-process preview jobs; no job survives its process restarting.
export function failInterruptedProcessing() {
	return db
		.update(fileMetadata)
		.set({ processing_status: 'failed' })
		.where(eq(fileMetadata.processing_status, 'pending'))
		.returning({ id: fileMetadata.id })
		.all().length;
}
