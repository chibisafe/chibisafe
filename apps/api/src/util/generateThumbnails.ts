import { eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { fileMetadata, files, mediaCleanup } from '@/db/schema/files.ts';
import { exifTool } from '@/util/exifTool.ts';
import { stageStoredFile } from '@/util/fileStorage.ts';
import { getAvailableMediaPath } from '@/util/mediaAvailability.ts';
import { runFfmpeg } from '@/util/runFfmpeg.ts';
import { getSetting } from '@/util/settings.ts';
import { createTaskLimiter, TaskLimitError } from '@/util/taskLimiter.ts';

const acquireThumbnail = createTaskLimiter({ concurrency: 2, maxQueued: 32 });
const scale =
	'scale=320:320:force_original_aspect_ratio=decrease:flags=lanczos+accurate_rnd+full_chroma_int:out_range=pc';

async function generateThumbnailFiles({
	isVideoFile,
	isImageFile,
	filename,
	identifier,
	fileMetadataId,
	inputPath,
}: {
	readonly fileMetadataId?: number | undefined;
	readonly filename: string;
	readonly identifier: string;
	readonly inputPath: string;
	readonly isImageFile?: boolean | undefined;
	readonly isVideoFile?: boolean | undefined;
}) {
	let generated = false;
	if (isImageFile || isVideoFile) {
		try {
			const extension = isVideoFile ? 'webm' : 'webp';
			const outputPath = `../../uploads/thumbnails/${identifier}.${extension}`;

			const args = [
				...(isVideoFile ? ['-t', '5', '-r', '24'] : []),
				'-sws_flags',
				'accurate_rnd+full_chroma_int',
				'-vf',
				scale,
				...(isVideoFile ? [] : ['-fps_mode', 'vfr', '-frames:v', '1', '-update', '1']),
				'-vcodec',
				isVideoFile ? 'libvpx-vp9' : 'libwebp',
				'-lossless',
				'0',
				'-compression_level',
				'6',
				...(isVideoFile ? ['-crf', '30', '-b:v', '0'] : ['-quality', '75']),
				'-an',
				'-sn',
				'-dn',
				outputPath,
			];

			const { exitCode } = await runFfmpeg({ inputPath, outputArgs: args });

			if (exitCode === 0 && fileMetadataId) {
				generated = true;
				try {
					const exifData = await exifTool.read(outputPath);

					db.transaction((tx) => {
						const returningFileMetadata = tx
							.update(fileMetadata)
							.set({
								uuid: ulid(),
								thumbnail_width: exifData.ImageWidth ?? exifData.ExifImageWidth ?? null,
								thumbnail_height: exifData.ImageHeight ?? exifData.ExifImageHeight ?? null,
							})
							.where(eq(fileMetadata.id, fileMetadataId))
							.returning({ id: fileMetadata.id })
							.get();

						if (returningFileMetadata) {
							return returningFileMetadata;
						}

						tx.rollback();
						return undefined;
					});
				} catch (error) {
					generated = false;
					console.error('Failed to read exif tags', error);
				}
			} else {
				console.error(`Failed to generate thumbnail for ${filename}`);
			}
		} catch (error) {
			console.error(error);
		}

		if (isVideoFile) {
			try {
				const { exitCode } = await runFfmpeg({
					inputPath,
					outputArgs: [
						'-sws_flags',
						'accurate_rnd+full_chroma_int',
						'-vf',
						scale,
						'-frames:v',
						'1',
						'-vcodec',
						'libwebp',
						'-lossless',
						'0',
						'-compression_level',
						'6',
						'-quality',
						'75',
						'-an',
						'-sn',
						'-dn',
						`../../uploads/thumbnails/${identifier}.webp`,
					],
				});

				if (exitCode !== 0) {
					generated = false;
					console.error(`Failed to generate thumbnail for ${filename}`);
				}
			} catch (error) {
				generated = false;
				console.error(error);
			}
		}
	}
	return generated;
}

const active = new Map<number, Promise<boolean>>();
export async function generateThumbnails(
	options: Omit<Parameters<typeof generateThumbnailFiles>[0], 'inputPath'> & {
		readonly inputPath?: string | undefined;
	},
): Promise<boolean> {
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
			if ((!options.isImageFile && !options.isVideoFile) || !enabled) {
				setStatus('skipped');
				return false;
			}
			setStatus('pending');
			using _slot = await acquireThumbnail();
			let generated: boolean;
			if (options.inputPath) {
				generated = await generateThumbnailFiles({ ...options, inputPath: options.inputPath });
			} else {
				const stored = db.select({ path: files.path }).from(files).where(eq(files.filename, options.filename)).get();
				await using staged = await stageStoredFile(stored?.path ?? `uploads/${options.filename}`);
				generated = await generateThumbnailFiles({ ...options, inputPath: staged.path });
			}
			// An encoder can finish after the original deletion or quarantine cleanup.
			if (generated && id !== undefined && !getAvailableMediaPath(options.filename)) {
				db.insert(mediaCleanup)
					.values(['webp', 'webm'].map((ext) => ({ path: `uploads/thumbnails/${options.identifier}.${ext}` })))
					.onConflictDoNothing()
					.run();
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
