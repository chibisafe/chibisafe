import { isSensitiveAccountRoute } from '@/utils/sensitiveAccountRoutes';

export const SERVER_FUNCTION_BODY_LIMIT = 1024 * 1024;

/** Bound RPC parsing without imposing the same limit on chunk uploads or streamed API requests. */
export async function limitServerFunctionRequest(request: Request): Promise<Request | Response> {
	const pathname = new URL(request.url).pathname.replace(/\/$/, '');
	if ((!/^\/_serverFn(?:\/|$)/.test(pathname) && !isSensitiveAccountRoute(pathname)) || !request.body) return request;
	const tooLarge = () => new Response('Server function request is too large.', { status: 413 });
	const declaredSize = Number(request.headers.get('content-length'));
	if (declaredSize > SERVER_FUNCTION_BODY_LIMIT) {
		await request.body.cancel();
		return tooLarge();
	}
	const reader = request.body.getReader();
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	let size = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > SERVER_FUNCTION_BODY_LIMIT) {
				await reader.cancel();
				return tooLarge();
			}
			chunks.push(new Uint8Array(value));
		}
	} finally {
		reader.releaseLock();
	}
	// Nitro may supply a request adapter rather than a native Request instance.
	return new Request(request.url, {
		method: request.method,
		headers: request.headers,
		body: new Blob(chunks),
		signal: request.signal,
		redirect: request.redirect
	});
}
