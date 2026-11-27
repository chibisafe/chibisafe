import { strictObject, z } from '@/schemas/zod.ts';

const uuidListSchema = z.array(z.string().min(1).max(64)).min(1).max(200);

export const fileMembershipsPostBodySchema = strictObject({
	targetType: z.enum(['folder', 'tag']),
	operation: z.enum(['add', 'remove']),
	targetUuids: uuidListSchema,
	fileUuids: uuidListSchema,
}).meta({ description: 'Add or remove files from folders or tags' });

const membershipFailureCodeSchema = z
	.enum([
		'TARGET_NOT_FOUND',
		'TARGET_FORBIDDEN',
		'FILE_NOT_FOUND',
		'FILE_FORBIDDEN',
		'ALREADY_ATTACHED',
		'NOT_ATTACHED',
	])
	.meta({ id: 'MembershipMutationFailureCode' });

const membershipFailureSchema = strictObject({
	fileUuid: z.string(),
	code: membershipFailureCodeSchema,
}).meta({ id: 'MembershipMutationFailure' });

const membershipTargetResultSchema = strictObject({
	targetUuid: z.string(),
	status: z.enum(['success', 'partial', 'failed']),
	succeededFileUuids: z.array(z.string()),
	failed: z.array(membershipFailureSchema),
}).meta({ id: 'MembershipMutationTargetResult' });

export const fileMembershipsPostResponseSchema = strictObject({
	results: z.array(membershipTargetResultSchema),
}).meta({ id: 'MembershipMutationResponse' });
