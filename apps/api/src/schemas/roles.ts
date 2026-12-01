import { roleSummarySchema, permissionsSchema } from '@/schemas/entities.ts';
import { strictObject, z } from '@/schemas/zod.ts';

export const roleSchema = roleSummarySchema
	.extend({
		storageQuota: z.number().int().min(-1).meta({ description: 'Storage quota in bytes; -1 means unlimited' }),
	})
	.meta({
		id: 'Role',
		description: 'Role',
	});

export const rolePermissionsSchema = permissionsSchema.meta({
	id: 'RolePermissions',
	description: 'Permissions of the role',
});

export const rolesPermissionsSchema = strictObject({
	roles: z.array(roleSummarySchema).meta({ description: 'Roles of the user' }),
	storageQuota: z.number().meta({ description: 'Storage quota of the role' }),
	storageQuotaUsed: z.number().meta({ description: 'Storage quota used by the user' }),
	filesCount: z.number().meta({ description: 'Number of files of the user' }),
	permissions: rolePermissionsSchema,
}).meta({
	id: 'RolesPermissions',
	description: 'Role permissions',
});

const roleWithPermissionsSchema = roleSchema.extend({
	permissions: rolePermissionsSchema,
});

export const rolesPostBodySchema = strictObject({
	name: roleSchema.shape.name.trim().min(1).max(100),
	storageQuota: roleSchema.shape.storageQuota.optional(),
	permissions: rolePermissionsSchema.partial().optional(),
}).meta({
	description: 'Body for creating of a role',
});

export const rolesPostResponseSchema = roleWithPermissionsSchema;

export const rolesGetResponseSchema = strictObject({
	count: z.number().meta({ description: 'Number of roles' }),
	results: z.array(roleWithPermissionsSchema).meta({ description: 'List of roles' }),
}).meta({
	description: 'Response for listing roles',
});

export const roleGetParamsSchema = strictObject({
	uuid: z.string(),
}).meta({
	description: 'Params for listing of a role',
});

export const roleGetResponseSchema = roleWithPermissionsSchema;

export const rolePatchParamsSchema = strictObject({
	uuid: z.string(),
}).meta({
	description: 'Params for patching of a role',
});

export const rolePatchBodySchema = strictObject({
	name: roleSchema.shape.name.trim().min(1).max(100).optional(),
	storageQuota: roleSchema.shape.storageQuota.optional(),
	permissions: rolePermissionsSchema.partial().optional(),
}).meta({ description: 'Role fields to update' });

export const rolePatchResponseSchema = roleWithPermissionsSchema;

export const roleDeleteParamsSchema = strictObject({
	uuid: z.string(),
}).meta({
	description: 'Params for deleting of a role',
});
