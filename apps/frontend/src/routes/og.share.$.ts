import { createFileRoute } from '@tanstack/react-router';

async function imageResponse({ request }: { request: Request }) {
	// Keep native image processing and font shaping out of ordinary page startup.
	const { sharingCardResponse } = await import('@/utils/sharingCardResponse.server');
	return sharingCardResponse(request);
}

export const Route = createFileRoute('/og/share/$')({
	server: {
		handlers: {
			GET: imageResponse,
			HEAD: imageResponse
		}
	}
});
