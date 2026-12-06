import { stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { fileMetadata, files } from '@/db/schema/files.ts';

async function getThumbnailMtime(identifier: string) {
	for (const extension of ['webp', 'webm']) {
		try {
			const fileStat = await stat(`../../uploads/thumbnails/${identifier}.${extension}`);
			return String(Math.trunc(fileStat.mtimeMs));
		} catch {}
	}

	return null;
}

export async function getThumbnailVersions(identifiers: readonly string[]) {
	const uniqueIdentifiers = [...new Set(identifiers.filter(Boolean))];
	if (!uniqueIdentifiers.length) return new Map<string, string>();
	const locations = db
		.select({ identifier: files.identifier, base: fileMetadata.s3_thumbnail_base })
		.from(files)
		.innerJoin(fileMetadata, eq(fileMetadata.file_id, files.id))
		.where(inArray(files.identifier, uniqueIdentifiers))
		.all();
	const versions = new Map(
		locations.flatMap(({ identifier, base }) => (base ? [[identifier, basename(base)] as const] : [])),
	);
	const entries = await Promise.all(
		uniqueIdentifiers
			.filter((identifier) => !versions.has(identifier))
			.map(async (identifier) => [identifier, await getThumbnailMtime(identifier)] as const),
	);
	for (const [identifier, version] of entries) {
		if (version !== null) versions.set(identifier, version);
	}
	return versions;
}
