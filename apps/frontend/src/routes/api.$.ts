import { proxyBackend } from '@/lib/backendProxy.server';
import { guardAccountApi } from '@/utils/accountApiGuard.server';
import { apiProxyHeaders } from '@/utils/apiProxyHeaders.server';
import { createFileRoute } from '@tanstack/react-router';

async function proxyApi({ request }: { request: Request }) {
	const headers = apiProxyHeaders(request);
	if (headers instanceof Response) return headers;
	const denied = await guardAccountApi(request);
	if (denied) return denied;
	return proxyBackend(request, undefined, { headers });
}

export const Route = createFileRoute('/api/$')({
	server: {
		handlers: {
			GET: proxyApi,
			HEAD: proxyApi,
			OPTIONS: proxyApi,
			POST: proxyApi,
			PATCH: proxyApi,
			PUT: proxyApi,
			DELETE: proxyApi
		}
	}
});
