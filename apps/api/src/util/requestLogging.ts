import type { FastifyRequest } from 'fastify';

export function serializeRequest(request: FastifyRequest) {
	return {
		method: request.method,
		url: request.routeOptions?.url ?? '[unmatched]',
		hostname: request.hostname,
		remoteAddress: request.ip,
	};
}
