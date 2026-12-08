import { createFileRoute } from '@tanstack/react-router';

async function serve({ request }: { request: Request }) {
	const headers = { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, no-cache' };
	if (request.method === 'HEAD') return new Response(null, { headers });
	const { loadPublicSiteSettings } = await import('@/lib/publicSiteSettings.server');
	const { siteName } = await loadPublicSiteSettings(request.signal);
	return Response.json(
		{
			name: siteName,
			short_name: siteName,
			start_url: '/',
			icons: [
				{ src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
				{ src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' }
			],
			theme_color: '#030711',
			background_color: '#030711',
			display: 'standalone'
		},
		{ headers }
	);
}

export const Route = createFileRoute('/site.webmanifest')({
	server: { handlers: { GET: serve, HEAD: serve } }
});
