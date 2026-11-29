// Node 26's HTTP/2 fetch dispatcher can queue later requests behind an open SSE
// response. Keep event streams on their own HTTP/1.1 pool, away from API calls.
let eventStreamTransport:
	| Promise<{
			dispatcher: import('undici').Agent;
			fetch: typeof import('undici').fetch;
	  }>
	| undefined;

export async function eventStreamFetch(request: Request): Promise<Response> {
	if (!eventStreamTransport)
		eventStreamTransport = import('undici').then(({ Agent, fetch }) => ({
			dispatcher: new Agent({ allowH2: false }),
			fetch
		}));
	const { dispatcher, fetch } = await eventStreamTransport;
	// Node 24's bundled fetch uses an older dispatcher interface. Keep fetch and
	// Agent from the same Undici version, and bridge their Request/Response classes.
	const response = await fetch(request.url, {
		dispatcher,
		method: request.method,
		headers: request.headers,
		body: request.body,
		duplex: 'half',
		redirect: request.redirect,
		signal: request.signal
	});
	// Undici types its native Web stream through node:stream/web, whose generic
	// pipeThrough signature differs from lib.dom. The runtime stream is identical.
	return new Response(response.body as ReadableStream<Uint8Array> | null, {
		status: response.status,
		statusText: response.statusText,
		headers: [...response.headers]
	});
}
