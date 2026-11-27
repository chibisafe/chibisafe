import { countResultsSchema, uuidParamSchema } from '@/schemas/common.ts';
import { inviteSummarySchema, userSummarySchema } from '@/schemas/entities.ts';
import { strictObject, z } from '@/schemas/zod.ts';

export const userInviteSchema = inviteSummarySchema;

export const invitesPostBodySchema = strictObject({
	expiresAt: inviteSummarySchema.shape.expiresAt
		.optional()
		.meta({ description: 'Timestamp of when the invite expires' }),
}).meta({
	description: 'Body for creating an invite',
});

export const invitesPostResponseSchema = userInviteSchema.extend({
	inviteCode: z.string().meta({ description: 'Invite token, returned only on creation' }),
});

const inviteWithUsersSchema = strictObject({
	...userInviteSchema.shape,
	user: userSummarySchema.nullable(),
	invitee: userSummarySchema.nullable(),
});

export const invitesGetResponseSchema = countResultsSchema(inviteWithUsersSchema, 'List of invites').meta({
	description: 'Response for listing invites',
});

export const inviteGetParamsSchema = uuidParamSchema.meta({
	description: 'Params for getting an invite',
});

export const inviteGetResponseSchema = inviteWithUsersSchema.meta({
	description: 'Response for getting an invite',
});

export const invitePatchParamsSchema = uuidParamSchema.meta({
	description: 'Params for patching an invite',
});

export const invitePatchBodySchema = strictObject({
	expiresAt: invitesPostBodySchema.shape.expiresAt.optional(),
})
	.refine((body) => body.expiresAt !== undefined, 'Provide expiresAt')
	.meta({
		description: 'Body for patching an invite',
	});

export const invitePatchResponseSchema = userInviteSchema;

export const inviteDeleteParamsSchema = uuidParamSchema.meta({
	description: 'Params for deleting an invite',
});
