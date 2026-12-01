import { crawlerResponse } from '@/utils/crawling';
import { publicRequest } from '@/utils/publicRequest.server';
import { logServerRequest } from '@/utils/requestLogging.server';
import { secureResponse } from '@/utils/securityHeaders.server';
import { limitServerFunctionRequest } from '@/utils/serverFunctionLimits.server';
import { withServerRequestContext } from '@/utils/serverRequestContext.server';
import { videoSharingResponse } from '@/utils/videoSharingResponse.server';
import type { Register } from '@tanstack/react-router';
import { type RequestHandler, createStartHandler, defaultStreamHandler } from '@tanstack/react-start/server';
import { getServerFnById } from '#tanstack-start-server-fn-resolver';

const handleRequest = createStartHandler(defaultStreamHandler);
const fetch: RequestHandler<Register> = (request, options) =>
	logServerRequest(
		'request',
		request,
		() =>
			withServerRequestContext(request, async () => {
				const crawler = crawlerResponse(request);
				if (crawler) return crawler;
				// Drop known scanner paths before router loaders or backend lookups.
				if (/^\/(?:\.env|\.git(?:\/.*)?|wp-admin(?:\/.*)?|wp-login\.php)$/.test(new URL(request.url).pathname))
					return new Response(null, { status: 404 });
				const limited = await limitServerFunctionRequest(request);
				if (limited instanceof Response) return secureResponse(request, limited);
				const publicFacingRequest = publicRequest(limited);
				const preview = await videoSharingResponse(publicFacingRequest);
				return secureResponse(request, preview ?? (await handleRequest(publicFacingRequest, options)));
			}),
		async id => {
			const serverFunction = await getServerFnById(id, { origin: 'client' });
			return serverFunction.serverFnMeta;
		}
	);

export default { fetch };
