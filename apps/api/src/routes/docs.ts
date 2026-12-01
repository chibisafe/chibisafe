import type { FastifyPluginAsyncZodOpenApi, FastifyZodOpenApiSchema } from 'fastify-zod-openapi';

const route: FastifyPluginAsyncZodOpenApi = async (app) => {
	app.get(
		'/api/docs/json',
		{
			schema: {
				tags: ['Root'],
			} satisfies FastifyZodOpenApiSchema,
		},
		() => app.swagger(),
	);
};

export default route;
