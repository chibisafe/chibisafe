import type { PublicFolder } from '@/utils/sharingMetadata';

export const MAX_COVER_BYTES = 8 * 1024 * 1024;
const rasterMime = /^image\/(?:jpeg|png|gif|webp|avif)(?:;|$)/i;

export function sharingCoverURLs(folder: PublicFolder, mediaBase: URL): URL[] {
	const cover = folder.coverImage;
	const metadata = cover?.fileMetadata;
	if (!cover || !metadata) return [];
	const urls: URL[] = [];
	if (
		/^[A-Za-z0-9_-]{1,256}$/.test(cover.identifier) &&
		metadata.thumbnailWidth &&
		metadata.thumbnailHeight &&
		!['failed', 'pending', 'skipped'].includes(metadata.processingStatus)
	) {
		const url = new URL(`thumbnails/${cover.identifier}.webp`, mediaBase);
		if (cover.thumbnailVersion) url.searchParams.set('v', cover.thumbnailVersion);
		urls.push(url);
	}
	if (
		metadata.mimeType &&
		rasterMime.test(metadata.mimeType) &&
		/^[A-Za-z0-9_.-]+\.(?:jpg|jpeg|png|gif|webp|avif)$/i.test(cover.filename) &&
		metadata.size <= MAX_COVER_BYTES &&
		(metadata.originalWidth ?? 0) * (metadata.originalHeight ?? 0) <= 16_000_000
	)
		urls.push(new URL(cover.filename, mediaBase));
	return urls;
}

function isRasterImage(bytes: Buffer): boolean {
	return (
		bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
		(bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
		/^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6)) ||
		(bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') ||
		(bytes.toString('ascii', 4, 8) === 'ftyp' && /^(?:avif|avis)$/.test(bytes.toString('ascii', 8, 12)))
	);
}

/** Never redirects, authenticates, or accepts a client-supplied media URL. */
export async function fetchSharingCover(urls: URL[], signal: AbortSignal): Promise<Buffer | undefined> {
	for (const url of urls) {
		try {
			const response = await fetch(url, { redirect: 'manual', signal, headers: { Accept: 'image/*' } });
			if (
				response.status !== 200 ||
				!rasterMime.test(response.headers.get('content-type') ?? '') ||
				Number(response.headers.get('content-length')) > MAX_COVER_BYTES ||
				!response.body
			) {
				await response.body?.cancel();
				continue;
			}
			const chunks: Uint8Array[] = [];
			let length = 0;
			const reader = response.body.getReader();
			try {
				while (true) {
					const { done, value } = await reader.read();
					if (done) break;
					length += value.byteLength;
					if (length > MAX_COVER_BYTES) throw new Error('Cover is too large');
					chunks.push(value);
				}
			} finally {
				await reader.cancel().catch(() => {});
			}
			const bytes = Buffer.concat(chunks);
			if (isRasterImage(bytes)) return bytes;
		} catch {
			if (signal.aborted) return undefined;
		}
	}
	return undefined;
}
