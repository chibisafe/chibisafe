import { strictObject, z } from '@/schemas/zod.ts';

const webAuthnCredentialSchema = z.object({
	id: z.string().min(1),
	rawId: z.string().min(1),
	type: z.literal('public-key'),
	clientExtensionResults: z.unknown().optional(),
	authenticatorAttachment: z.string().nullable().optional(),
});

export const passkeyRegisterVerifyBodySchema = strictObject({
	credential: webAuthnCredentialSchema
		.extend({
			response: z.object({
				attestationObject: z.string().min(1),
				clientDataJSON: z.string().min(1),
				transports: z.array(z.string()).optional(),
			}),
		})
		.meta({ description: 'Registration response from WebAuthn API' }),
	name: z.string().trim().min(1).max(100).optional().meta({ description: 'Friendly name for the passkey' }),
}).meta({
	description: 'Body for verifying passkey registration',
});

export const passkeyLoginVerifyBodySchema = strictObject({
	credential: webAuthnCredentialSchema
		.extend({
			response: z.object({
				authenticatorData: z.string().min(1),
				clientDataJSON: z.string().min(1),
				signature: z.string().min(1),
				userHandle: z.string().optional(),
			}),
		})
		.meta({ description: 'Authentication response from WebAuthn API' }),
	challengeId: z.ulid().meta({ description: 'Challenge identifier from login-options' }),
}).meta({
	description: 'Body for verifying passkey login',
});

export const passkeyCredentialSchema = strictObject({
	uuid: z.string(),
	name: z.string().nullable(),
	deviceType: z.string(),
	backedUp: z.boolean(),
	transports: z.array(z.string()).nullable(),
	createdAt: z.string(),
});

export const passkeyCredentialsListResponseSchema = z.array(passkeyCredentialSchema).meta({
	description: 'List of passkey credentials',
});

export const passkeyCredentialParamsSchema = strictObject({
	uuid: z.string().meta({ description: 'UUID of the passkey credential' }),
}).meta({
	description: 'Params for passkey credential operations',
});

export const passkeyRenameBodySchema = strictObject({
	name: z.string().trim().min(1).max(100).meta({ description: 'New name for the passkey' }),
}).meta({
	description: 'Body for renaming a passkey',
});
