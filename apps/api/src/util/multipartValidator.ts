import type { FastifySchemaCompiler } from 'fastify';
import { validatorCompiler } from 'fastify-zod-openapi';

/**
 * Route-level validator compiler that skips body validation for multipart routes.
 *
 * `@fastify/multipart` consumes the request body as a stream (`request.parts()`),
 * leaving `request.body` as `null`. The body schema is kept in the route for
 * Swagger documentation but should not be validated at runtime.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function multipartValidatorCompiler(...[args]: Parameters<FastifySchemaCompiler<any>>) {
	if (args.httpPart === 'body') {
		return () => ({ value: undefined });
	}

	return validatorCompiler(args);
}
