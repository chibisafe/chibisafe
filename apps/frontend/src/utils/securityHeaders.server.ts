import { crawlHeaders } from '@/utils/crawling';
import { isMediaPath, publicVideoFilename } from '@/utils/publicMedia';
import { isSensitiveAccountRoute } from '@/utils/sensitiveAccountRoutes';

const MEDIA_RESOURCE_POLICY =
	"default-src 'none'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
const UNFRAMED_MEDIA_POLICY = `${MEDIA_RESOURCE_POLICY}; frame-ancestors 'none'`;
// Sandbox uploaded documents even when their MIME type permits active content.
export const MEDIA_CONTENT_SECURITY_POLICY = `sandbox; ${UNFRAMED_MEDIA_POLICY}`;

const PLAYABLE_MEDIA_TYPES = new Set([
	'video/mp4',
	'video/webm',
	'video/ogg',
	'video/quicktime',
	'video/x-m4v',
	'audio/mpeg',
	'audio/mp4',
	'audio/webm',
	'audio/ogg',
	'audio/wav',
	'audio/x-wav',
	'audio/flac',
	'audio/aac'
]);

export function secureResponse(request: Request, response: Response): Response {
	const pathname = new URL(request.url).pathname;
	const media = isMediaPath(pathname);
	const html = response.headers.get('content-type')?.toLowerCase().includes('text/html');
	const serverFunction = /^\/_serverFn(?:\/|$)/.test(pathname);
	const accountApi = isSensitiveAccountRoute(pathname);
	const redirect = response.status >= 300 && response.status < 400 && !pathname.startsWith('/api/');
	const headers = new Headers(response.headers);
	for (const [name, value] of Object.entries(crawlHeaders(pathname, response.status))) headers.set(name, value);
	if (publicVideoFilename(pathname)) headers.append('Vary', 'User-Agent, Accept, Range');
	if (!media && !html && !serverFunction && !accountApi && !redirect)
		return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
	headers.set('X-Content-Type-Options', 'nosniff');
	if (media) {
		const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() ?? '';
		const pdf = contentType === 'application/pdf' && (response.ok || response.status === 304);
		// An opaque sandbox origin breaks the browser's native player when it fetches its source again.
		if (response.status === 304 && !contentType) {
			// A typeless revalidation must retain the cached representation's MIME-specific policy.
			headers.delete('Content-Security-Policy');
			headers.delete('X-Frame-Options');
		} else {
			// Native PDF viewers need an unsandboxed frame, limited to our own origin.
			headers.set(
				'Content-Security-Policy',
				pdf
					? `${MEDIA_RESOURCE_POLICY}; frame-ancestors 'self'`
					: PLAYABLE_MEDIA_TYPES.has(contentType)
						? UNFRAMED_MEDIA_POLICY
						: MEDIA_CONTENT_SECURITY_POLICY
			);
			headers.set('X-Frame-Options', pdf ? 'SAMEORIGIN' : 'DENY');
		}
		headers.set('Referrer-Policy', 'no-referrer');
	} else {
		headers.set('Cache-Control', 'private, no-store');
		if (html) {
			// Hydration scripts remain permitted; this policy only restricts framing and base URLs.
			headers.append('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
			headers.set('X-Frame-Options', 'DENY');
			headers.set('Referrer-Policy', 'same-origin');
		}
	}
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
