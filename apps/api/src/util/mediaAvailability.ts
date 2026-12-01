import { unlinkSync } from 'node:fs';
import { eq, isNull, and, sql } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { fileMetadata, files, mediaCleanup, quarantineFiles } from '@/db/schema/files.ts';
import { markNSFWFiles } from '@/util/contentWarnings.ts';

export function isMediaAvailable(name: string) {
	const match = /^thumbnails\/(?<identifier>[A-Za-z0-9_-]+)\.(?:webp|webm)$/.exec(name)?.groups?.identifier;
	const lookup = match ? eq(files.identifier, match) : eq(files.filename, name);
	return Boolean(
		db
			.select({ id: files.id })
			.from(files)
			.leftJoin(quarantineFiles, eq(quarantineFiles.file_id, files.id))
			.where(and(lookup, isNull(quarantineFiles.id)))
			.get(),
	);
}

export function findVideoPreviewIdentifier(filename: string): string | undefined {
	const file = db
		.select({ uuid: files.uuid, identifier: files.identifier, mime: fileMetadata.mime_type })
		.from(files)
		.innerJoin(fileMetadata, eq(fileMetadata.file_id, files.id))
		.leftJoin(quarantineFiles, eq(quarantineFiles.file_id, files.id))
		.where(and(eq(files.filename, filename), isNull(quarantineFiles.id)))
		.get();
	if (!file?.mime?.startsWith('video/') || markNSFWFiles([file])[0]?.isNSFW) return undefined;
	return file.identifier;
}

export function retryMediaCleanup() {
	for (const { path } of db
		.select()
		.from(mediaCleanup)
		.orderBy(sql`rowid`)
		.limit(128)
		.all()) {
		try {
			db.transaction(
				(tx) => {
					if (/^uploads\/(?:quarantine\/|thumbnails\/)?[A-Za-z0-9_-]+(?:\.[A-Za-z0-9]+)?$/.test(path)) {
						const live = path.startsWith('uploads/quarantine/')
							? tx.select({ id: quarantineFiles.id }).from(quarantineFiles).where(eq(quarantineFiles.path, path)).get()
							: isMediaAvailable(path.slice('uploads/'.length));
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
			// Move a persistent filesystem failure behind the rest of the queue.
			db.transaction((tx) => {
				tx.delete(mediaCleanup).where(eq(mediaCleanup.path, path)).run();
				tx.insert(mediaCleanup).values({ path }).run();
			});
			console.error('Media cleanup deferred', (error as NodeJS.ErrnoException).code);
		}
	}
}
