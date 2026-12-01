import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	app.get(
		'/api/v1',
		{
			schema: {
				tags: ['Root'],
			} satisfies FastifyZodOpenApiSchema,
		},
		() => ({ message: 'Hello!' }),
	);
};

export default route;
