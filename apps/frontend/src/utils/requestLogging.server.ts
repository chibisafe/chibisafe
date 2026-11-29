import { AsyncLocalStorage } from 'node:async_hooks';

const context = new AsyncLocalStorage<string>();
type RequestScope = 'request' | 'backend' | 'proxy';
type ResolveServerFunctionMetadata = (id: string) => Promise<unknown>;

export function requestLogUrl(value: string) {
	const url = new URL(value);
	url.username = '';
	url.password = '';
	url.hash = '';
	const segments = url.pathname.split('/');
	const decoded = segments.map(segment => {
		try {
			return decodeURIComponent(segment).toLowerCase();
		} catch {
			return '';
		}
	});
	if (decoded[1] === 'share' && segments[2]) segments[2] = '[redacted]';
	if (decoded.slice(1, 5).join('/') === 'api/v1/folders/public' && segments[5]) segments[5] = '[redacted]';
	url.pathname = segments.join('/');
	for (const key of [...url.searchParams.keys()]) {
		if (/token|password|secret|key|signature|credential|authorization|invite|share|redirect|return/i.test(key))
			url.searchParams.set(key, '[redacted]');
	}
	return url.toString();
}

function serverFunctionLogTarget(metadata: unknown) {
	if (
		!metadata ||
		typeof metadata !== 'object' ||
		!('name' in metadata) ||
		!('filename' in metadata) ||
		typeof metadata.name !== 'string' ||
		typeof metadata.filename !== 'string'
	)
		return;
	const file = metadata.filename.split('?')[0].replace(/^\//, '');
	if (/^src\/[\w.$/-]+\.[cm]?[jt]sx?$/.test(file) && /^[$A-Z_a-z][$\w]*$/.test(metadata.name))
		return `serverFn:${metadata.name} (${file})`;
}

// Development IDs encode metadata; production IDs resolve through Start's generated registry.
export async function requestLogTarget(value: string, resolveServerFunction?: ResolveServerFunctionMetadata) {
	const url = new URL(value);
	const match = url.pathname.match(/\/_serverFn(?:\/(.*))?$/);
	if (!match) return requestLogUrl(value);
	try {
		const id = decodeURIComponent((match[1] ?? '').split('/')[0]);
		if (!/^[\w-]{1,4096}$/.test(id)) return 'serverFn:unknown';
		try {
			const decoded: unknown = JSON.parse(Buffer.from(id, 'base64url').toString('utf8'));
			if (
				decoded &&
				typeof decoded === 'object' &&
				'file' in decoded &&
				'export' in decoded &&
				typeof decoded.file === 'string' &&
				typeof decoded.export === 'string'
			) {
				const target = serverFunctionLogTarget({
					name: decoded.export.replace(/_createServerFn_handler$/, ''),
					filename: decoded.file
				});
				if (target) return target;
			}
		} catch {
			/* Production IDs are hashes rather than encoded metadata. */
		}
		if (resolveServerFunction) {
			const target = serverFunctionLogTarget(await resolveServerFunction(id));
			if (target) return target;
		}
	} catch {
		/* Invalid or unavailable functions must not break request logging or expose RPC arguments. */
	}
	return 'serverFn:unknown';
}

/** Log headers immediately and stream completion separately, without buffering SSE/media. */
export async function logServerRequest(
	scope: RequestScope,
	request: Request,
	send: () => Response | Promise<Response>,
	resolveServerFunction?: ResolveServerFunctionMetadata
): Promise<Response> {
	const id = crypto.randomUUID().slice(0, 8);
	const parent = context.getStore();
	const started = performance.now();
	const target = await requestLogTarget(request.url, resolveServerFunction);
	const label = `[http:${scope}] ${id}${parent ? ` parent=${parent}` : ''} ${request.method} ${target}`;
	const write = (event: string) =>
		console.info(`${new Date().toISOString()} ${label} ${event} ${Math.round(performance.now() - started)}ms`);
	write('START');
	let status: number | undefined;
	let finished = false;
	const finish = (event: string) => {
		if (finished) return;
		finished = true;
		write(`${status ?? 'NO_RESPONSE'} ${event}`);
	};
	try {
		const response = await (scope === 'request' ? context.run(id, send) : send());
		status = response.status;
		write(`${status} HEADERS`);
		if (!response.body) {
			finish('END');
			return response;
		}
		const reader = response.body.getReader();
		const body = new ReadableStream<Uint8Array>({
			async pull(controller) {
				try {
					const result = await reader.read();
					if (result.done) {
						finish('END');
						controller.close();
					} else controller.enqueue(result.value);
				} catch (cause) {
					finish(cause instanceof Error ? cause.name : 'ERROR');
					controller.error(cause);
				}
			},
			async cancel(reason) {
				finish('CANCELLED');
				await reader.cancel(reason);
			}
		});
		return new Response(body, {
			status: response.status,
			statusText: response.statusText,
			headers: response.headers
		});
	} catch (cause) {
		finish(cause instanceof Error ? cause.name : 'ERROR');
		throw cause;
	}
}
