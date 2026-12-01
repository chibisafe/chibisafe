import { countResultsSchema, noContentResponseSchema } from '@/schemas/common.ts';
import { permissionsSchema } from '@/schemas/entities.ts';
import { dateTimeSchema, strictObject, z } from '@/schemas/zod.ts';

const apiKeyScopeItemSchema = permissionsSchema.keyof();

export const apiKeyScopeSchema = z.array(apiKeyScopeItemSchema).meta({
	description: 'Scoped app permissions granted to the API key',
});

export const apiKeySchema = strictObject({
	id: z.string().meta({ description: 'API key id' }),
	name: z.string().nullable().meta({ description: 'API key display name' }),
	start: z.string().nullable().meta({ description: 'Stored starting characters of the API key' }),
	prefix: z.string().nullable().meta({ description: 'API key prefix' }),
	enabled: z.boolean().meta({ description: 'Whether the API key is enabled' }),
	expiresAt: dateTimeSchema.nullable().meta({ description: 'When the API key expires' }),
	createdAt: dateTimeSchema.meta({ description: 'When the API key was created' }),
	updatedAt: dateTimeSchema.meta({ description: 'When the API key was last updated' }),
	inheritsPermissions: z.boolean().meta({ description: 'Whether the key follows all current account permissions' }),
	scope: apiKeyScopeSchema.meta({ description: 'Effective API key scope within the app' }),
	metadata: z.record(z.string(), z.unknown()).nullable().meta({ description: 'Metadata stored with the API key' }),
}).meta({
	id: 'ApiKey',
	description: 'API key',
});

export const apiKeysGetResponseSchema = countResultsSchema(apiKeySchema, 'API keys').meta({
	id: 'ApiKeysResponse',
	description: 'Paginated API keys response',
});

export const myApiKeyPostBodySchema = strictObject({
	name: z.string().optional().meta({ description: 'API key display name' }),
	expiresIn: z.number().int().positive().nullable().optional().meta({
		description: 'API key expiration in milliseconds',
	}),
	scope: apiKeyScopeSchema.nullable().optional(),
	metadata: z.record(z.string(), z.unknown()).optional(),
}).meta({
	description: 'Body for creating an API key',
});

export const myApiKeyPostResponseSchema = apiKeySchema
	.extend({
		key: z.string().meta({ description: 'Secret API key, returned only at creation' }),
	})
	.meta({
		id: 'CreateApiKeyResponse',
		description: 'Created API key',
	});

export const myApiKeyParamsSchema = strictObject({
	keyId: z.string(),
}).meta({
	description: 'Params for a user API key',
});

export const myApiKeyPatchBodySchema = strictObject({
	name: z.string().optional(),
	enabled: z.boolean().optional(),
	expiresIn: z.number().int().positive().nullable().optional(),
	scope: apiKeyScopeSchema.nullable().optional(),
	metadata: z.record(z.string(), z.unknown()).optional(),
}).meta({
	description: 'Body for updating an API key',
});

export const myApiKeyPatchResponseSchema = apiKeySchema.meta({
	id: 'UpdateApiKeyResponse',
	description: 'Updated API key',
});

export { noContentResponseSchema };
