import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Blake3Hasher } from '@napi-rs/blake-hash';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { fileMetadata, files, quarantineFiles } from '@/db/schema/files.ts';

export async function hashFile({ file, userId }: { file: Readable; userId?: number }) {
	const hasher = new Blake3Hasher();
	await pipeline(file, async (chunks) => {
		for await (const chunk of chunks) {
			hasher.update(chunk);
		}
	});
	const hash = hasher.digest('hex');
	const dbFile = db
		.select({ id: files.id, uuid: files.uuid, identifier: files.identifier, filename: files.filename })
		.from(files)
		.innerJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
		.leftJoin(quarantineFiles, eq(files.id, quarantineFiles.file_id))
		.where(
			and(
				eq(fileMetadata.hash, hash),
				userId === undefined ? isNull(files.user_id) : eq(files.user_id, userId),
				isNull(quarantineFiles.file_id),
			),
		)
		.get();

	return { hash, dbFile };
}
