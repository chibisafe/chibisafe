import { dateTimeSchema, strictObject, z } from '@/schemas/zod.ts';

export const sessionParamsSchema = strictObject({
	id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).meta({ description: 'Session ID' }),
});

export const sessionsResponseSchema = z
	.array(
		strictObject({
			id: z.number(),
			ipAddress: z.string().nullable(),
			userAgent: z.string().nullable(),
			impersonated: z.boolean(),
			createdAt: dateTimeSchema,
			expiresAt: dateTimeSchema,
			current: z.boolean(),
		}),
	)
	.meta({ description: 'Active sign-in sessions for the current account' });
