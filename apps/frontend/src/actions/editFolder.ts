import { protectedAPIServer } from '@/lib/openAPIServer';
import { invalidateRoutes } from '@/router';
import { type ActionResult, error, isFetchError, ok } from '@/utils/actions';
import { handleSessionResult } from '@/utils/sessionExpiry';
import { createServerFn } from '@tanstack/react-start';
import { ValiError, flatten, literal, nonEmpty, nullable, object, parse, pipe, string } from 'valibot';

const EditFolderSchema = object({
	name: pipe(string(), nonEmpty('Please enter a folder name.')),
	description: nullable(string()),
	isNSFW: nullable(literal('on'))
});

const runEditFolder = createServerFn({ method: 'POST' })
	.validator((data: FormData) => data)
	.handler(async ({ data }): Promise<ActionResult<null>> => {
		const formData = data;
		const uuid = formData.get('_uuid')?.toString() ?? '';

		try {
			const { name, description, isNSFW } = parse(EditFolderSchema, {
				name: formData.get('name'),
				description: formData.get('description'),
				isNSFW: formData.get('isNSFW')
			});

			const { error: fetchError } = await protectedAPIServer.PATCH('/api/v1/folders/{uuid}', {
				params: {
					path: {
						uuid
					}
				},
				body: { name, description, isNSFW: isNSFW === 'on' }
			});

			if (fetchError) {
				return error(fetchError.message);
			}
			return ok(null);
		} catch (error_) {
			if (isFetchError(error_)) {
				return error({ root: 'Failed to connect to the server. Please try again later.' });
			}

			if (error_ instanceof ValiError) {
				return error(flatten<typeof EditFolderSchema>(error_.issues).nested);
			}

			return error(error_);
		}
	});

export async function editFolder(uuid: string, _: ActionResult<null>, formData: FormData): Promise<ActionResult<null>> {
	formData.set('_uuid', uuid);
	try {
		const result = handleSessionResult(
			await runEditFolder({ data: formData, signal: AbortSignal.timeout(35_000) })
		);
		if (result.ok) void invalidateRoutes().catch(() => undefined);
		return result;
	} catch {
		return error('Unable to confirm the request. Your input has been kept. Check the latest data before retrying.');
	}
}
