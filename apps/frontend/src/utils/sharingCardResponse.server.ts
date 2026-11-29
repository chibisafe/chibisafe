import { createHash } from 'node:crypto';
import { loadPublicFolder } from '@/lib/publicSharing.server';
import { renderSharingCard } from '@/utils/sharingCard.server';
import { loadSharingFonts } from '@/utils/sharingCardFonts.server';
import { fetchSharingCover, sharingCoverURLs } from '@/utils/sharingCover.server';
import type { PublicFolder } from '@/utils/sharingMetadata';
import { useStorage } from 'nitro/storage';

const CACHE_TTL = 60_000;
const MAX_CACHE_BYTES = 24 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 32;
type CachedCard = { body: Buffer; etag: string; expires: number };
const cards = new Map<string, CachedCard>();
const pending = new Map<string, Promise<CachedCard>>();
let cacheBytes = 0;
let fonts: ReturnType<typeof loadSharingFonts> | undefined;

function getFonts() {
	fonts ??= loadSharingFonts(async filename => {
		const bytes = await useStorage('assets:sharing').getItemRaw<Uint8Array>(filename);
		if (!bytes) throw new Error(`Missing sharing font: ${filename}`);
		return bytes;
	}).catch(error => {
		fonts = undefined;
		throw error;
	});
	return fonts;
}

function deleteCard(key: string) {
	const card = cards.get(key);
	if (card) cacheBytes -= card.body.byteLength;
	cards.delete(key);
}

async function albumCard(folder: PublicFolder): Promise<CachedCard | undefined> {
	const mediaBase = new URL(
		`${(import.meta.env.VITE_BASE_API_URL || '/api/media').replace(/\/$/, '')}/`,
		process.env.BASE_API_URL
	);
	if (!['http:', 'https:'].includes(mediaBase.protocol) || mediaBase.username || mediaBase.password)
		throw new Error('Invalid sharing media origin');
	const urls = sharingCoverURLs(folder, mediaBase);
	const isNSFW = Boolean(folder.isNSFW || folder.coverImage?.isNSFW);
	const key = createHash('sha256')
		.update(
			JSON.stringify([
				2,
				folder.name,
				folder.filesCount,
				isNSFW,
				folder.updatedAt,
				folder.coverImage?.uuid,
				folder.coverImage?.fileMetadata?.hash,
				urls.map(url => url.href)
			])
		)
		.digest('hex');
	const cached = cards.get(key);
	if (cached && cached.expires > Date.now()) {
		cards.delete(key);
		cards.set(key, cached);
		return cached;
	}
	deleteCard(key);
	const existing = pending.get(key);
	if (existing) return existing;
	// Bound image decoding/rendering memory; do not grow an unbounded request queue.
	if (pending.size >= 2) return undefined;
	const job = (async () => {
		const [cover, loadedFonts] = await Promise.all([
			fetchSharingCover(urls, AbortSignal.timeout(5_000)),
			getFonts()
		]);
		const card = {
			kind: 'album' as const,
			name: Array.from(folder.name).slice(0, 512).join(''),
			filesCount: folder.filesCount,
			isNSFW
		};
		let body: Buffer;
		try {
			body = await renderSharingCard({ ...card, cover }, loadedFonts);
		} catch (error) {
			if (!cover) throw error;
			// A corrupt, oversized, or unsupported source still produces the named no-cover card.
			body = await renderSharingCard(card, loadedFonts);
		}
		const result = {
			body,
			etag: `"${createHash('sha256').update(body).digest('hex')}"`,
			expires: Date.now() + CACHE_TTL
		};
		while (cards.size && (cards.size >= MAX_CACHE_ENTRIES || cacheBytes + body.byteLength > MAX_CACHE_BYTES))
			deleteCard(cards.keys().next().value!);
		if (body.byteLength <= MAX_CACHE_BYTES) {
			cards.set(key, result);
			cacheBytes += body.byteLength;
		}
		return result;
	})();
	pending.set(key, job);
	try {
		return await job;
	} finally {
		pending.delete(key);
	}
}

export async function sharingCardResponse(request: Request): Promise<Response> {
	const identifier = /^\/og\/share\/([A-Za-z0-9_-]{1,128})\.png$/.exec(new URL(request.url).pathname)?.[1];
	const errorResponse = (status: number, message: string) =>
		new Response(request.method === 'HEAD' ? null : message, {
			status,
			headers: {
				'Cache-Control': 'private, no-store',
				'Content-Type': 'text/plain; charset=utf-8',
				...(status === 503 ? { 'Retry-After': '2' } : {})
			}
		});
	if (!identifier) return errorResponse(404, 'Shared album unavailable.');
	try {
		// Always check expiry/revocation and current warning flags before consulting the image cache or ETag.
		const folder = await loadPublicFolder(
			identifier,
			AbortSignal.any([request.signal, AbortSignal.timeout(5_000)])
		);
		if (!folder) return errorResponse(404, 'Shared album unavailable.');
		const card = await albumCard(folder);
		if (!card) return errorResponse(503, 'Sharing image temporarily unavailable.');
		const headers = {
			'Content-Type': 'image/png',
			'Cache-Control': 'public, no-cache, must-revalidate',
			'X-Content-Type-Options': 'nosniff',
			ETag: card.etag
		};
		const unchanged = request.headers
			.get('if-none-match')
			?.split(',')
			.some(tag => tag.trim().replace(/^W\//, '') === card.etag || tag.trim() === '*');
		if (unchanged) return new Response(null, { status: 304, headers });
		return new Response(request.method === 'HEAD' ? null : new Uint8Array(card.body), {
			headers: { ...headers, 'Content-Length': String(card.body.byteLength) }
		});
	} catch (error) {
		console.error('Unable to generate sharing image', error);
		return errorResponse(503, 'Sharing image temporarily unavailable.');
	}
}
