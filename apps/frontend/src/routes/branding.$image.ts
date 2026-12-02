import { createFileRoute } from '@tanstack/react-router';

async function edit({ request, params }: { request: Request; params: { image: string } }) {
	const { editBrandingImageResponse } = await import('@/utils/branding.server');
	return editBrandingImageResponse(request, params.image);
}

async function serve({ request, params }: { request: Request; params: { image: string } }) {
	const { brandingImageResponse } = await import('@/utils/branding.server');
	return brandingImageResponse(request, params.image);
}

export const Route = createFileRoute('/branding/$image')({
	server: {
		handlers: {
			GET: serve,
			HEAD: serve,
			PUT: edit,
			DELETE: edit
		}
	}
});
