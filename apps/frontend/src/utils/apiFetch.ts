import { THUMBNAIL_REGENERATION_TIMEOUT_MS } from '@/utils/thumbnailRegeneration';

function requestTimeout(request: Request) {
	const { pathname } = new URL(request.url);
	return request.method === 'POST' &&
		/^\/api\/v1\/files\/(?:bulk-regenerate-thumbnails|[^/]+\/regenerate-thumbnail)$/.test(pathname)
		? THUMBNAIL_REGENERATION_TIMEOUT_MS
		: 30_000;
}

// Keep JSON API requests from pinning server functions and route loaders indefinitely.
// The signal also bounds response-body consumption, not just receipt of the headers.
export function apiFetch(request: Request, timeoutMs = requestTimeout(request)): Promise<Response> {
	return fetch(request, {
		signal: AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)])
	});
}
