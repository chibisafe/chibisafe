import { openAPIClient } from '@/lib/openAPIClient';
import { requireSuccess } from '@/utils/account';
import type { components } from '@/utils/openapiSchema';

export type AuditActor = components['schemas']['UserReference'];
export async function loadAuditActors(signal: AbortSignal): Promise<AuditActor[]> {
	const users = new Map<string, AuditActor>();
	let offset = 0;
	while (true) {
		const page = requireSuccess(
			await openAPIClient.GET('/api/v1/users', {
				params: { query: { limit: 100, offset } },
				signal
			})
		);
		for (const user of page.results) users.set(user.uuid, { uuid: user.uuid, username: user.username });
		offset += page.results.length;
		if (offset >= page.count) break;
		if (!page.results.length) throw new Error('The user list is incomplete. Please retry.');
	}
	return [...users.values()].sort((a, b) => a.username.localeCompare(b.username));
}
