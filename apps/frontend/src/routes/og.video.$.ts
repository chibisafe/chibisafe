import { videoSharingImageResponse } from '@/utils/videoSharingResponse.server';
import { createFileRoute } from '@tanstack/react-router';

const imageResponse = ({ request }: { request: Request }) => videoSharingImageResponse(request);

export const Route = createFileRoute('/og/video/$')({
	server: { handlers: { GET: imageResponse, HEAD: imageResponse } }
});
