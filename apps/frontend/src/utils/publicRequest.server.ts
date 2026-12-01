/** Use the configured public origin for CSRF and proxy checks behind internal HTTP/TLS termination. */
export function publicRequest(request: Request, publicOrigin = process.env.PUBLIC_ORIGIN): Request {
	if (!publicOrigin) return request;
	const configured = new URL(publicOrigin);
	if (
		!['http:', 'https:'].includes(configured.protocol) ||
		configured.pathname !== '/' ||
		configured.search ||
		configured.hash ||
		configured.username ||
		configured.password
	)
		throw new Error('PUBLIC_ORIGIN must be an HTTP(S) origin without a path or credentials.');
	const url = new URL(request.url);
	if (url.origin === configured.origin) return request;
	url.protocol = configured.protocol;
	url.host = configured.host;
	url.port = configured.port;
	const headers = new Headers(request.headers);
	headers.set('Host', configured.host);
	return new Request(url, {
		method: request.method,
		headers,
		body: request.body,
		signal: request.signal,
		redirect: request.redirect,
		duplex: 'half'
	} as RequestInit);
}
