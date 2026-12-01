import { stat } from 'node:fs/promises';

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
	const entries = await Promise.all(
		uniqueIdentifiers.map(async (identifier) => [identifier, await getThumbnailMtime(identifier)] as const),
	);

	return new Map(entries.filter((entry): entry is readonly [string, string] => entry[1] !== null));
}
