import { createFileRoute } from '@tanstack/react-router';

async function serve({ request }: { request: Request }) {
	const { siteSharingCardResponse } = await import('@/utils/sharingCardResponse.server');
	return siteSharingCardResponse(request);
}

export const Route = createFileRoute('/og/site.png')({
	server: { handlers: { GET: serve, HEAD: serve } }
});
