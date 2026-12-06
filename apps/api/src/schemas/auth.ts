import { permissionsSchema, roleSummarySchema } from '@/schemas/entities.ts';
import { newPasswordSchema, newUsernameSchema } from '@/schemas/identity.ts';
import { secondFactorCodeSchema } from '@/schemas/twoFactor.ts';
import { strictObject, z } from '@/schemas/zod.ts';

export const registerBodySchema = strictObject({
	inviteCode: z.string().max(200).meta({ description: 'Invite code' }).optional(),
	username: newUsernameSchema.meta({ description: 'Username of the user' }),
	password: newPasswordSchema.meta({ description: 'Password of the user' }),
}).meta({
	description: 'Body for a register request',
});

export const loginBodySchema = strictObject({
	username: z.string().max(128).meta({ description: 'Username of the user' }),
	password: z.string().max(1_024).meta({ description: 'Password of the user' }),
	code: secondFactorCodeSchema
		.optional()
		.meta({ description: 'Authenticator or recovery code when two-factor authentication is enabled' }),
}).meta({
	description: 'Body for a login request',
});

export const loginFailureSchema = strictObject({
	message: z.string(),
	code: z.enum(['TWO_FACTOR_REQUIRED', 'TWO_FACTOR_INVALID']).optional(),
});

export const loginResponseSchema = strictObject({
	user: strictObject({
		uuid: z.string().meta({ description: 'UUID of the user' }),
		username: z.string().max(128).meta({ description: 'Username of the user' }),
		banned: z.boolean().meta({ description: 'Whether the user is banned' }),
		roles: z.array(roleSummarySchema).meta({ description: 'Roles assigned to the user' }),
		storageQuota: z.number().meta({ description: 'Storage quota in bytes' }),
		permissions: permissionsSchema,
	}),
}).meta({
	id: 'LoginResponse',
	description: 'Response for a successful login or registration',
});
