export type MembershipMutationFailureCode =
	| 'TARGET_NOT_FOUND'
	| 'TARGET_FORBIDDEN'
	| 'FILE_NOT_FOUND'
	| 'FILE_FORBIDDEN'
	| 'ALREADY_ATTACHED'
	| 'NOT_ATTACHED';

export type MembershipMutationFailure = {
	readonly fileUuid: string;
	readonly code: MembershipMutationFailureCode;
};

export type MembershipMutationTargetResult = {
	readonly targetUuid: string;
	readonly status: 'success' | 'partial' | 'failed';
	readonly succeededFileUuids: string[];
	readonly failed: MembershipMutationFailure[];
};

export function createMembershipTargetFailure(
	targetUuid: string,
	fileUuids: readonly string[],
	code: MembershipMutationFailureCode,
): MembershipMutationTargetResult {
	return finalizeMembershipTargetResult({
		targetUuid,
		succeededFileUuids: [],
		failed: fileUuids.map((fileUuid) => ({ fileUuid, code })),
	});
}

export function finalizeMembershipTargetResult(input: {
	readonly targetUuid: string;
	readonly succeededFileUuids: readonly string[];
	readonly failed: readonly MembershipMutationFailure[];
}): MembershipMutationTargetResult {
	const succeededFileUuids = [...input.succeededFileUuids];
	const failed = [...input.failed];

	const status = succeededFileUuids.length === 0 ? 'failed' : failed.length === 0 ? 'success' : 'partial';

	return {
		targetUuid: input.targetUuid,
		status,
		succeededFileUuids,
		failed,
	};
}
