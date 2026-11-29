import type { paths } from '@/utils/openapiSchema';
import type { Client } from 'openapi-fetch';

export type MembershipMutation = {
	kind: 'folders' | 'tags';
	target: string;
	action: 'add' | 'remove';
	files: string[];
};

/** Submit precise pairs: a cross product of all changed targets/files would change untouched memberships. */
export async function applyMembershipChanges(client: Client<paths>, changes: readonly MembershipMutation[]) {
	const failures: string[] = [];
	for (const change of changes) {
		for (let offset = 0; offset < change.files.length; offset += 200) {
			const { data, error } = await client.POST('/api/v1/file-memberships', {
				body: {
					targetType: change.kind === 'folders' ? 'folder' : 'tag',
					operation: change.action,
					targetUuids: [change.target],
					fileUuids: change.files.slice(offset, offset + 200)
				}
			});
			if (error || !data) {
				failures.push(`${change.kind} / ${change.target}: ${error?.message ?? 'Unable to save memberships.'}`);
				continue;
			}
			for (const target of data.results) {
				for (const failure of target.failed) {
					// A concurrent edit may already have reached the requested state.
					if (change.action === 'add' && failure.code === 'ALREADY_ATTACHED') continue;
					if (change.action === 'remove' && failure.code === 'NOT_ATTACHED') continue;
					failures.push(`${change.kind} / ${target.targetUuid} / ${failure.fileUuid}: ${failure.code}`);
				}
			}
		}
	}
	return failures.length
		? { ok: false as const, message: `Some memberships were not changed. ${failures.join('; ')}` }
		: { ok: true as const, message: 'Changes saved.' };
}
