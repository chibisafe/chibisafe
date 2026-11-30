import { proxyBackend } from '@/lib/backendProxy.server';
import { publicMediaTarget } from '@/utils/publicMedia';
import { legacyShareTarget } from '@/utils/publicSharePath';
import { createFileRoute } from '@tanstack/react-router';

const oauthDiscoveryPaths = new Set([
	'/.well-known/oauth-authorization-server',
	'/.well-known/oauth-protected-resource',
	'/.well-known/oauth-protected-resource/api/mcp'
]);

async function proxyPublicResource({ request }: { request: Request }) {
	const incoming = new URL(request.url);
	const legacyShare = legacyShareTarget(incoming.pathname);
	if (legacyShare)
		return new Response(null, { status: 308, headers: { Location: `${legacyShare}${incoming.search}` } });

	if (oauthDiscoveryPaths.has(incoming.pathname)) {
		const headers = new Headers(request.headers);
		headers.delete('cookie');
		headers.delete('authorization');
		return proxyBackend(request, undefined, { headers });
	}
	const target = publicMediaTarget(incoming.pathname);
	if (!target) return new Response(null, { status: 404 });
	return proxyBackend(request, `${target}${incoming.search}`);
}

export const Route = createFileRoute('/$')({
	server: { handlers: { GET: proxyPublicResource, HEAD: proxyPublicResource } }
});
