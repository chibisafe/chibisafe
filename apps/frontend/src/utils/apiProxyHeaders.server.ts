import { isSensitiveAccountRoute } from '@/utils/sensitiveAccountRoutes';

/** Keep cookie requests same-origin while allowing explicit API-key clients and their CORS preflights. */
export function apiProxyHeaders(request: Request): Headers | Response {
	const headers = new Headers(request.headers);
	const origin = headers.get('origin');
	if (!origin || origin === new URL(request.url).origin) {
		headers.delete('origin');
		return headers;
	}
	const apiKey = headers.get('x-api-key')?.trim();
	const keyPreflight =
		request.method === 'OPTIONS' &&
		Boolean(headers.get('access-control-request-method')) &&
		headers
			.get('access-control-request-headers')
			?.split(',')
			.some(name => name.trim().toLowerCase() === 'x-api-key');
	if ((!apiKey && !keyPreflight) || isSensitiveAccountRoute(new URL(request.url).pathname))
		return new Response('Origin not allowed', { status: 403 });
	// A key client must never fall back to an ambient browser session. Keep Origin so
	// the backend owns CORS responses and still rejects foreign-origin auth routes.
	headers.delete('cookie');
	return headers;
}
