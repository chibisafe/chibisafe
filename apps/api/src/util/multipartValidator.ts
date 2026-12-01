import type { FastifySchemaCompiler } from 'fastify';
import { validatorCompiler } from 'fastify-zod-openapi';

/**
 * Route-level validator compiler that skips body validation for multipart routes.
 *
 * `@fastify/multipart` consumes the request body as a stream (`request.parts()`),
 * leaving `request.body` as `null`. The body schema is kept in the route for
 * Swagger documentation but should not be validated at runtime.
 */
export const multipartValidatorCompiler: FastifySchemaCompiler<unknown> = (args) => {
	if (args.httpPart === 'body') {
		return () => ({ value: undefined });
	}

	// Fastify passes the schema for the current request part even though the route type describes the entire schema.
	return validatorCompiler(args as Parameters<typeof validatorCompiler>[0]);
};
