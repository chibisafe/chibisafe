import { protectedAPIServer } from '@/lib/openAPIServer';
import { publicSiteSettingsQuery } from '@/lib/publicSiteSettings.functions';
import { getRouter, invalidateRoutes } from '@/router';
import { type ActionResult, error, isFetchError, ok } from '@/utils/actions';
import { settingsPayload } from '@/utils/instanceSettings';
import { handleSessionResult } from '@/utils/sessionExpiry';
import { createServerFn } from '@tanstack/react-start';

const runEditSettings = createServerFn({ method: 'POST' })
	.validator((data: FormData) => data)
	.handler(async ({ data }): Promise<ActionResult<null>> => {
		const formData = data;

		try {
			const data = settingsPayload(formData);

			const { error: fetchError } = await protectedAPIServer.PATCH('/api/v1/settings', {
				body: data
			});

			if (fetchError) {
				return error(fetchError.message);
			}
			return ok(null);
		} catch (error_) {
			if (isFetchError(error_)) {
				return error({ root: 'Failed to connect to the server. Please try again later.' });
			}

			return error(error_);
		}
	});

export async function editSettings(_: ActionResult<null>, formData: FormData): Promise<ActionResult<null>> {
	const result = handleSessionResult(await runEditSettings({ data: formData }));
	if (result.ok && typeof window !== 'undefined') {
		const { queryClient } = getRouter().options.context;
		const { queryKey } = publicSiteSettingsQuery();
		await queryClient.cancelQueries({ queryKey });
		await queryClient.invalidateQueries({ queryKey, refetchType: 'none' });
		await invalidateRoutes();
	}
	return result;
}
