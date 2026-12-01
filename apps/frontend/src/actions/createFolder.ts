import { protectedAPIServer } from '@/lib/openAPIServer';
import { type ActionResult, error, isFetchError, ok } from '@/utils/actions';
import { handleSessionResult } from '@/utils/sessionExpiry';
import { createServerFn } from '@tanstack/react-start';
import { ValiError, flatten, literal, nonEmpty, nullable, object, parse, pipe, string } from 'valibot';

const CreateFolderSchema = object({
	name: pipe(string(), nonEmpty('Please enter a folder name.')),
	description: nullable(string()),
	isNSFW: nullable(literal('on'))
});

const runCreateFolder = createServerFn({ method: 'POST' })
	.validator((data: FormData) => data)
	.handler(async ({ data }): Promise<ActionResult<null>> => {
		const formData = data;

		try {
			const { name, description, isNSFW } = parse(CreateFolderSchema, {
				name: formData.get('name'),
				description: formData.get('description'),
				isNSFW: formData.get('isNSFW')
			});

			const { error: fetchError } = await protectedAPIServer.POST('/api/v1/folders', {
				body: { name, description, isNSFW: isNSFW === 'on' }
			});

			if (fetchError) {
				return error(fetchError.message);
			}
			return ok(null);
		} catch (error_) {
			if (error_ instanceof Error && error_.name === 'TimeoutError') {
				return error(
					'The backend did not respond in time. Check the folder list before retrying; creation may have completed.'
				);
			}
			if (isFetchError(error_)) {
				return error({ root: 'Failed to connect to the server. Please try again later.' });
			}

			if (error_ instanceof ValiError) {
				return error(flatten<typeof CreateFolderSchema>(error_.issues).nested);
			}

			return error(error_);
		}
	});

export async function createFolder(_: ActionResult<null>, formData: FormData): Promise<ActionResult<null>> {
	try {
		// Bound the RPC too: a stalled frontend handler must not leave useActionState pending.
		return handleSessionResult(await runCreateFolder({ data: formData, signal: AbortSignal.timeout(35_000) }));
	} catch (cause) {
		return error(
			cause instanceof Error && cause.name === 'TimeoutError'
				? 'The request timed out. Check the folder list before retrying; creation may have completed.'
				: 'Unable to reach the server. Your folder details have been kept so you can retry.'
		);
	}
}
