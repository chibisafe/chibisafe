import { countResultsSchema, uuidParamSchema } from '@/schemas/common.ts';
import { permissionsSchema, roleSummarySchema, userSummarySchema } from '@/schemas/entities.ts';
import { newPasswordSchema, newUsernameSchema } from '@/schemas/identity.ts';
import { dateTimeSchema, strictObject, z } from '@/schemas/zod.ts';

export const userWithRolesSchema = strictObject({
	...userSummarySchema.shape,
	roles: z.array(roleSummarySchema).meta({ description: 'Roles of the user' }),
}).meta({
	id: 'UserWithRoles',
	description: 'User with roles',
});

export const usersPostBodySchema = strictObject({
	username: newUsernameSchema.meta({ description: 'Username of the user' }),
	password: newPasswordSchema.meta({ description: 'Password of the user' }),
	roleUuids: z.array(z.string()).optional().meta({ description: 'UUIDs of the roles of the user' }),
}).meta({
	description: 'Body for creating a user',
});

export const usersPostResponseSchema = userWithRolesSchema;

export const usersGetResponseSchema = countResultsSchema(
	strictObject({
		...userWithRolesSchema.shape,
		storageQuota: z.number().meta({ description: 'Storage quota of the user' }),
		storageQuotaUsed: z.number().meta({ description: 'Storage quota used by the user' }),
		filesCount: z.number().meta({ description: 'Number of files of the user' }),
	}),
	'List of users',
).meta({
	description: 'Response for listing users',
});

export const userRolesGetResponseSchema = strictObject({
	roles: z.array(roleSummarySchema).meta({ description: 'Roles of the user' }),
	storageQuota: z.number().meta({ description: 'Storage quota of the role' }),
	storageQuotaUsed: z.number().meta({ description: 'Storage quota used by the user' }),
	filesCount: z.number().meta({ description: 'Number of files of the user' }),
	permissions: permissionsSchema,
}).meta({
	description: 'Response for listing roles of a user',
});

const currentUserBaseSchema = userSummarySchema.omit({ createdAt: true }).extend({
	roles: userRolesGetResponseSchema.shape.roles,
	storageQuota: userRolesGetResponseSchema.shape.storageQuota,
	storageQuotaUsed: userRolesGetResponseSchema.shape.storageQuotaUsed,
	filesCount: userRolesGetResponseSchema.shape.filesCount,
	permissions: userRolesGetResponseSchema.shape.permissions,
	apiKey: z.string().nullable().meta({ description: 'API key of the user' }),
});

export const userGetMeResponseSchema = currentUserBaseSchema.extend({ impersonating: z.boolean() }).meta({
	description: 'Response for getting the current user',
});

export const userPatchMeBodySchema = strictObject({
	username: newUsernameSchema.optional().meta({ description: 'Username of the current user' }),
	oldPassword: z.string().min(1).max(1_024).optional().meta({ description: 'Old password of the current user' }),
	newPassword: newPasswordSchema.optional().meta({ description: 'New password of the current user' }),
})
	.refine(
		(body) => body.username !== undefined || body.newPassword !== undefined,
		'Choose a username or password to change',
	)
	.refine(
		(body) => (body.newPassword !== undefined) === (body.oldPassword !== undefined),
		'Current and new passwords are both required',
	)
	.meta({
		description: 'Body for patching the current user',
	});

export const userPatchMeResponseSchema = currentUserBaseSchema.meta({
	description: 'Response for the updated current user',
});

export const userPostMeResponseSchema = strictObject({
	apiKey: z.string().meta({ description: 'API key of the current user' }),
	apiKeyEditedAt: dateTimeSchema.meta({ description: 'Date the API key was edited' }),
}).meta({
	description: 'Response for creating an API key for the current user',
});

export const userGetParamsSchema = uuidParamSchema.meta({
	description: 'Params for getting a user',
});

export const userGetResponseSchema = userWithRolesSchema;

export const userPostPurgeParamsSchema = uuidParamSchema.meta({
	description: 'Params for purging files of a user',
});

export const userGetRolesParamsSchema = uuidParamSchema.meta({
	description: 'Params for listing roles of a user',
});

export const userPatchRolesParamsSchema = uuidParamSchema.meta({
	description: 'Params for patching roles of a user',
});

export const userPatchRolesBodySchema = strictObject({
	uuids: z.array(z.string()).meta({ description: 'UUIDs of the roles to patch' }),
}).meta({
	description: 'Body for patching roles of a user',
});

export const userPatchParamsSchema = uuidParamSchema.meta({
	description: 'Params for patching a user',
});

export const userPatchBodySchema = strictObject({
	banned: z.boolean().meta({ description: 'Whether the user is banned' }),
}).meta({
	description: 'Body for patching a user',
});

export const userPatchResponseSchema = userSummarySchema;

export const userDeleteParamsSchema = uuidParamSchema.meta({
	description: 'Params for deleting a user',
});
