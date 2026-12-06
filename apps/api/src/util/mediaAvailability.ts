import { unlinkSync } from 'node:fs';

import { eq, isNull, and, sql } from 'drizzle-orm';

import { db } from '@/db/db.ts';
import { fileMetadata, files, mediaCleanup, quarantineFiles } from '@/db/schema/files.ts';
import { logger } from '@/logger.ts';
import { markNSFWFiles } from '@/util/contentWarnings.ts';
import { deleteS3Files, isS3Path, isValidS3Path } from '@/util/s3Storage.ts';

export function getAvailableMediaPath(name: string) {
	const match = /^thumbnails\/(?<identifier>[A-Za-z0-9_-]+)\.(?:webp|webm)$/.exec(name)?.groups?.identifier;
	const lookup = match ? eq(files.identifier, match) : eq(files.filename, name);
	const file = db
		.select({ path: files.path })
		.from(files)
		.leftJoin(quarantineFiles, eq(quarantineFiles.file_id, files.id))
		.where(and(lookup, isNull(quarantineFiles.id)))
		.get();
	if (!file) return undefined;
	return match ? `uploads/${name}` : file.path;
}

export function canPreviewVideo(filename: string, identifier: string): boolean {
	const file = db
		.select({ uuid: files.uuid, mime: fileMetadata.mime_type })
		.from(files)
		.innerJoin(fileMetadata, eq(fileMetadata.file_id, files.id))
		.leftJoin(quarantineFiles, eq(quarantineFiles.file_id, files.id))
		.where(and(eq(files.filename, filename), eq(files.identifier, identifier), isNull(quarantineFiles.id)))
		.get();
	if (!file?.mime?.startsWith('video/')) return false;
	return !markNSFWFiles([file])[0]?.isNSFW;
}

let remoteCleanupRunning = false;

export async function retryMediaCleanup() {
	if (remoteCleanupRunning) return;
	const remotePaths: string[] = [];
	for (const { path } of db
		.select()
		.from(mediaCleanup)
		.orderBy(sql`rowid`)
		.limit(128)
		.all()) {
		if (isS3Path(path)) {
			// Quarantine and restore retain the same private object while its file row exists.
			if (isValidS3Path(path) && !db.select({ id: files.id }).from(files).where(eq(files.path, path)).get()) {
				remotePaths.push(path);
			} else {
				db.delete(mediaCleanup).where(eq(mediaCleanup.path, path)).run();
			}
			continue;
		}
		try {
			db.transaction(
				(tx) => {
					if (/^uploads\/(?:quarantine\/|thumbnails\/)?[A-Za-z0-9_-]+(?:\.[A-Za-z0-9]+)?$/.test(path)) {
						const live = path.startsWith('uploads/quarantine/')
							? tx.select({ id: quarantineFiles.id }).from(quarantineFiles).where(eq(quarantineFiles.path, path)).get()
							: getAvailableMediaPath(path.slice('uploads/'.length));
						if (!live) {
							try {
								unlinkSync('../../' + path);
							} catch (error) {
								if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
							}
						}
					}
					tx.delete(mediaCleanup).where(eq(mediaCleanup.path, path)).run();
				},
				{ behavior: 'immediate' },
			);
		} catch (error) {
			deferCleanup(path);
			logger.error({ err: error, path }, 'Media cleanup deferred');
		}
	}
	if (!remotePaths.length) return;
	remoteCleanupRunning = true;
	try {
		const failed = await deleteS3Files(remotePaths);
		for (const path of remotePaths) {
			if (failed.has(path)) {
				deferCleanup(path);
				logger.error({ path }, 'S3 media cleanup deferred');
			} else {
				db.delete(mediaCleanup).where(eq(mediaCleanup.path, path)).run();
			}
		}
	} catch (error) {
		for (const path of remotePaths) deferCleanup(path);
		logger.error({ err: error }, 'S3 media cleanup deferred');
	} finally {
		remoteCleanupRunning = false;
	}
}

function deferCleanup(path: string) {
	db.transaction((tx) => {
		tx.delete(mediaCleanup).where(eq(mediaCleanup.path, path)).run();
		tx.insert(mediaCleanup).values({ path }).run();
	});
}
