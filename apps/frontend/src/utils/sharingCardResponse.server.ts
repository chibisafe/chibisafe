import { createHash } from 'node:crypto';
import { loadPublicFolder } from '@/lib/publicSharing.server';
import { loadPublicSiteSettings } from '@/lib/publicSiteSettings.server';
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

function albumCard(folder: PublicFolder, siteName: string) {
	const mediaBase = new URL(
		`${(import.meta.env.VITE_BASE_API_URL || '/api/media').replace(/\/$/, '')}/`,
		process.env.BASE_API_URL
	);
	if (!['http:', 'https:'].includes(mediaBase.protocol) || mediaBase.username || mediaBase.password)
		throw new Error('Invalid sharing media origin');
	const urls = sharingCoverURLs(folder, mediaBase);
	const isNSFW = Boolean(folder.isNSFW || folder.coverImage?.isNSFW);
	const key = cardKey([
		'album',
		siteName,
		folder.name,
		folder.filesCount,
		isNSFW,
		folder.updatedAt,
		folder.coverImage?.uuid,
		folder.coverImage?.fileMetadata?.hash,
		urls.map(url => url.href)
	]);
	return getCard(key, async () => {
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
		try {
			return await renderSharingCard({ ...card, cover }, loadedFonts, siteName);
		} catch (error) {
			if (!cover) throw error;
			// A corrupt, oversized, or unsupported source still produces the named no-cover card.
			return renderSharingCard(card, loadedFonts, siteName);
		}
	});
}

function cardKey(values: readonly unknown[]) {
	return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

async function getCard(key: string, render: () => Promise<Buffer>): Promise<CachedCard | undefined> {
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
		const body = await render();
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

function errorResponse(request: Request, status: number, message: string) {
	return new Response(request.method === 'HEAD' ? null : message, {
		status,
		headers: {
			'Cache-Control': 'private, no-store',
			'Content-Type': 'text/plain; charset=utf-8',
			...(status === 503 ? { 'Retry-After': '2' } : {})
		}
	});
}

export function siteSharingCardResponse(request: Request) {
	return imageResponse(request, async () => {
		const { siteName } = await loadPublicSiteSettings(request.signal);
		return getCard(cardKey(['site', siteName]), async () =>
			renderSharingCard({ kind: 'site' }, await getFonts(), siteName)
		);
	});
}

export function sharingCardResponse(request: Request) {
	const identifier = /^\/og\/share\/([A-Za-z0-9_-]{1,128})\.png$/.exec(new URL(request.url).pathname)?.[1];
	if (!identifier) return errorResponse(request, 404, 'Shared album unavailable.');
	return imageResponse(request, async () => {
		// Always check expiry/revocation and current warning flags before consulting the image cache or ETag.
		const signal = AbortSignal.any([request.signal, AbortSignal.timeout(5_000)]);
		const [folder, { siteName }] = await Promise.all([
			loadPublicFolder(identifier, signal),
			loadPublicSiteSettings(signal)
		]);
		return folder ? albumCard(folder, siteName) : null;
	});
}

async function imageResponse(request: Request, load: () => Promise<CachedCard | null | undefined>): Promise<Response> {
	try {
		const card = await load();
		if (card === null) return errorResponse(request, 404, 'Shared album unavailable.');
		if (!card) return errorResponse(request, 503, 'Sharing image temporarily unavailable.');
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
		return errorResponse(request, 503, 'Sharing image temporarily unavailable.');
	}
}
