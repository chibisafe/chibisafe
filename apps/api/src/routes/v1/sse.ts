import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';
import { authMiddleware } from '@/middlewares/auth.ts';
import { unauthorizedSchema } from '@/schemas/error.ts';
import { sseEventSchema } from '@/schemas/sse.ts';
import { isApiKeyActive } from '@/services/apiKey.ts';
import { isSessionActive } from '@/services/session.ts';
import { onServerEvent, onUserAccessChanged } from '@/util/serverEvents.ts';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	await app.register(authMiddleware);

	app.get(
		'/api/v1/sse',
		{
			sse: true,
			schema: {
				description:
					'Server-Sent Events stream for real-time notifications. Events are delivered as `text/event-stream`. The connection stays open until the client disconnects.',
				response: {
					200: sseEventSchema,
					401: unauthorizedSchema,
				},
				tags: ['SSE'],
			} satisfies FastifyZodOpenApiSchema,
		},
		async (request, reply) => {
			reply.sse.keepAlive();
			reply.sse.sendHeaders();
			reply.raw.write(': connected\n\n');
			request.log.debug({ userId: request.userId }, 'SSE stream opened');

			const checkAccess = () => {
				if (
					(request.sessionId && !isSessionActive(request.sessionId)) ||
					(request.apiKey && !isApiKeyActive(request.apiKey.id))
				) {
					reply.sse.close();
					return false;
				}
				return true;
			};
			const sendEvent = async (event: Parameters<Parameters<typeof onServerEvent>[1]>[0]) => {
				try {
					if (!checkAccess()) return;
					await reply.sse.send({ id: event.id, event: event.type, data: event.data });
				} catch (error) {
					request.log.error(
						{
							err: error,
							eventId: event.id,
							eventType: event.type,
							userId: request.userId,
						},
						'Failed to send SSE event',
					);
				}
			};

			const cleanup = onServerEvent(request.userId!, (event) => {
				void sendEvent(event);
			});

			const accessCleanup = onUserAccessChanged(request.userId!, checkAccess);
			const sessionCheck = setInterval(checkAccess, 15_000);
			return new Promise<void>((resolve) => {
				reply.sse.onClose(() => {
					request.log.debug({ userId: request.userId }, 'SSE stream closed');
					clearInterval(sessionCheck);
					accessCleanup();
					cleanup();
					resolve();
				});
			});
		},
	);
};

export default route;
