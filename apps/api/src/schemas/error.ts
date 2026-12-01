import { strictObject, z } from '@/schemas/zod.ts';

const errorMessageSchema = strictObject({
	message: z.string(),
});

export const badRequestSchema = errorMessageSchema.meta({
	id: 'BadRequest',
	description: 'Bad request',
});

export const unauthorizedSchema = errorMessageSchema.meta({
	id: 'Unauthorized',
	description: 'Unauthorized',
});

export const notFoundSchema = errorMessageSchema.meta({
	id: 'NotFound',
	description: 'Not found',
});

export const forbiddenSchema = errorMessageSchema.meta({
	id: 'Forbidden',
	description: 'Forbidden',
});

export const conflictSchema = errorMessageSchema.meta({
	id: 'Conflict',
	description: 'Conflict',
});

export const tooManyRequestsSchema = errorMessageSchema.meta({
	id: 'TooManyRequests',
	description: 'Too many requests',
});

export const internalServerErrorSchema = errorMessageSchema.meta({
	id: 'InternalServerError',
	description: 'Internal server error',
});
