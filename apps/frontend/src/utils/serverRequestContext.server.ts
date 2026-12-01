import { AsyncLocalStorage } from 'node:async_hooks';
import { isIP } from 'node:net';

type ServerRequestContext = {
	clientIP: string | undefined;
	userAgent: string | null;
	rotatedCookies: Map<string, string>;
};

const context = new AsyncLocalStorage<ServerRequestContext>();
/** Like the backend website, select from the right of an explicitly trusted proxy chain. */
export function resolveClientIP(request: Request, trustedHops = 0): string | undefined {
	if (!Number.isSafeInteger(trustedHops) || trustedHops < 0)
		throw new Error('FRONTEND_TRUST_PROXY_HOPS must be a nonnegative integer.');
	const peer = 'ip' in request && typeof request.ip === 'string' ? request.ip : undefined;
	if (!peer || !isIP(peer)) return undefined;
	if (trustedHops === 0) return peer;
	const chain =
		request.headers
			.get('x-forwarded-for')
			?.split(',')
			.map(address => address.trim()) ?? [];
	const address = chain[chain.length - trustedHops];
	return address && isIP(address) ? address : peer;
}

export function withServerRequestContext<T>(request: Request, run: () => T): T {
	return context.run(
		{
			clientIP: resolveClientIP(request, Number(process.env.FRONTEND_TRUST_PROXY_HOPS ?? '0')),
			userAgent: request.headers.get('user-agent'),
			rotatedCookies: new Map()
		},
		run
	);
}

export function backendRequestHeaders(headers = new Headers()): Headers {
	for (const name of [...headers.keys()]) {
		if (
			name === 'forwarded' ||
			name.startsWith('x-forwarded-') ||
			['x-real-ip', 'x-client-ip', 'cf-connecting-ip', 'true-client-ip', 'x-chibisafe-client-ip'].includes(name)
		)
			headers.delete(name);
	}
	const current = context.getStore();
	if (current?.clientIP) headers.set('X-Forwarded-For', current.clientIP);
	if (current?.userAgent) headers.set('User-Agent', current.userAgent);
	return headers;
}

export function rotatedSessionCookie(name: string): string | undefined {
	return context.getStore()?.rotatedCookies.get(name);
}

export function recordSessionCookie(name: string, value: string): void {
	context.getStore()?.rotatedCookies.set(name, value);
}

export function applyRotatedSessionCookies(headers: Headers): void {
	const rotated = context.getStore()?.rotatedCookies;
	if (!rotated?.size) return;
	const cookies = (headers.get('cookie') ?? '')
		.split(';')
		.map(cookie => cookie.trim())
		.filter(Boolean);
	const retained = cookies.filter(cookie => !rotated.has(cookie.slice(0, cookie.indexOf('='))));
	for (const [name, value] of rotated) if (value) retained.push(`${name}=${value}`);
	if (retained.length) headers.set('Cookie', retained.join('; '));
	else headers.delete('Cookie');
}
