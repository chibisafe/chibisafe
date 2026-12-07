import { openAPIClient } from '@/lib/openAPIClient';
import { requireSuccess } from '@/utils/account';
import type { Viewer } from '@/utils/adminAccess';
import { queryOptions } from '@tanstack/react-query';

export const instanceSettingsQueryKey = ['instance-settings'] as const;

export function instanceSettingsQueryOptions(viewer: Viewer | null) {
	return queryOptions({
		queryKey: [...instanceSettingsQueryKey, viewer?.uuid ?? null, Boolean(viewer?.permissions.canManageSettings)],
		retry: false,
		queryFn: async ({ signal }) => requireSuccess(await openAPIClient.GET('/api/v1/settings', { signal }))
	});
}
