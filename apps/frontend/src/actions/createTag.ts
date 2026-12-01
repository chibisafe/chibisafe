import { protectedAPIServer } from '@/lib/openAPIServer';
import { type ActionResult, error, isFetchError, ok } from '@/utils/actions';
import { handleSessionResult } from '@/utils/sessionExpiry';
import { createServerFn } from '@tanstack/react-start';
import { ValiError, array, flatten, nonEmpty, object, parse, pipe, string } from 'valibot';

const CreateTagSchema = object({
	name: pipe(string(), nonEmpty('Please enter a tag name.'))
});

const runCreateTag = createServerFn({ method: 'POST' })
	.validator((data: FormData) => data)
	.handler(async ({ data }): Promise<ActionResult<null>> => {
		const formData = data;

		try {
			const parents = parse(array(string()), formData.getAll('parents'));
			const { name } = parse(CreateTagSchema, {
				name: formData.get('name')
			});

			const { error: fetchError } = await protectedAPIServer.POST('/api/v1/tags', {
				body: {
					...(parents.length && { parents }),
					name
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

			if (error_ instanceof ValiError) {
				return error(flatten<typeof CreateTagSchema>(error_.issues).nested);
			}

			return error(error_);
		}
	});

export async function createTag(
	parents: string[],
	_: ActionResult<null>,
	formData: FormData
): Promise<ActionResult<null>> {
	formData.delete('parents');
	for (const parent of parents) formData.append('parents', parent);
	try {
		const result = handleSessionResult(await runCreateTag({ data: formData, signal: AbortSignal.timeout(35_000) }));
		return result;
	} catch {
		return error('Unable to confirm the request. Your input has been kept. Check the latest data before retrying.');
	}
}
