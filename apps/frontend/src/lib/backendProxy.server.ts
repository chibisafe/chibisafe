import { eventStreamFetch } from '@/lib/eventStreamFetch.server';
import { logServerRequest } from '@/utils/requestLogging.server';
import { applyRotatedSessionCookies, backendRequestHeaders } from '@/utils/serverRequestContext.server';

/** Stream bodies and preserve backend cache/range policy through the website's sole ingress. */
export async function proxyBackend(
	request: Request,
	targetPath?: string,
	options: { headers?: Headers } = {}
): Promise<Response> {
	const baseUrl = process.env.BASE_API_URL;
	if (!baseUrl) return new Response('BASE_API_URL is not configured', { status: 503 });
	const incoming = new URL(request.url);
	const target = new URL(targetPath ?? `${incoming.pathname}${incoming.search}`, baseUrl);
	const headers = backendRequestHeaders(new Headers(options.headers ?? request.headers));
	// API routes supply headers with their cookie/Origin policy already applied.
	if (!options.headers) headers.delete('origin');
	if (!headers.has('origin')) applyRotatedSessionCookies(headers);
	// fetch handles transport framing and decodes encoded responses. Request identity bytes
	// so media ranges and their Content-Length remain useful to browsers and downstream proxies.
	for (const name of ['host', 'connection', 'content-length', 'transfer-encoding', 'referer']) headers.delete(name);
	headers.set('accept-encoding', 'identity');
	const upstream = new Request(target, {
		method: request.method,
		headers,
		body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
		duplex: 'half',
		redirect: 'manual',
		signal: request.signal
	} as RequestInit);
	const response = await logServerRequest('proxy', upstream, () =>
		target.pathname === '/api/v1/sse' ? eventStreamFetch(upstream) : fetch(upstream)
	);
	const output = new Headers(response.headers);
	output.delete('transfer-encoding');
	if (output.has('content-encoding')) {
		output.delete('content-encoding');
		output.delete('content-length');
	}
	if (/^\/api\/media\/thumbnails\/[A-Za-z0-9_-]+\.webm$/.test(target.pathname))
		output.set('cache-control', `${output.get('cache-control') ?? 'public'}, no-transform`);
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers: output });
}
