import { isSensitiveAccountRoute } from '@/utils/sensitiveAccountRoutes';

/** Keep cookie requests same-origin while forwarding explicit API-key and MCP clients. */
export function apiProxyHeaders(request: Request): Headers | Response {
	const headers = new Headers(request.headers);
	const origin = headers.get('origin');
	const { origin: siteOrigin, pathname } = new URL(request.url);
	if (!origin || origin === siteOrigin) {
		headers.delete('origin');
		return headers;
	}
	if (pathname === '/api/mcp') {
		// Fastify checks the MCP origin allowlist and authenticates the bearer token.
		headers.delete('cookie');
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
	if ((!apiKey && !keyPreflight) || isSensitiveAccountRoute(pathname))
		return new Response('Origin not allowed', { status: 403 });
	// A key client must never fall back to an ambient browser session. Keep Origin so
	// the backend owns CORS responses and still rejects foreign-origin auth routes.
	headers.delete('cookie');
	return headers;
}
