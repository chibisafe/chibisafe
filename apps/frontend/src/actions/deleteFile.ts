import { protectedAPIServer } from '@/lib/openAPIServer';
import { invalidateRoutes } from '@/router';
import { type ActionResult, error, isFetchError, ok } from '@/utils/actions';
import { handleSessionResult } from '@/utils/sessionExpiry';
import { createServerFn } from '@tanstack/react-start';

const runDeleteFile = createServerFn({ method: 'POST' })
	.validator((data: string) => data)
	.handler(async ({ data }): Promise<ActionResult<null>> => {
		const uuid = data;

		try {
			const { error: fetchError } = await protectedAPIServer.POST('/api/v1/files/bulk-delete', {
				body: {
					uuids: [uuid]
				}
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

export async function deleteFile(_: ActionResult<null>, uuid: string): Promise<ActionResult<null>> {
	const result = handleSessionResult(await runDeleteFile({ data: uuid }));
	if (result.ok) await invalidateRoutes();
	return result;
}
