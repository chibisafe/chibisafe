import { protectedAPIServer } from '@/lib/openAPIServer';
import { invalidateRoutes } from '@/router';
import { type ActionResult, error, isFetchError, ok } from '@/utils/actions';
import { handleSessionResult } from '@/utils/sessionExpiry';
import { createServerFn } from '@tanstack/react-start';
import { ValiError, flatten, nonEmpty, object, parse, pipe, string } from 'valibot';

const CreateRoleSchema = object({
	name: pipe(string(), nonEmpty('Please enter a role name.'))
});

const runCreateRole = createServerFn({ method: 'POST' })
	.validator((data: FormData) => data)
	.handler(async ({ data }): Promise<ActionResult<null>> => {
		const formData = data;

		try {
			const { name } = parse(CreateRoleSchema, {
				name: formData.get('name')
			});

			const { error: fetchError } = await protectedAPIServer.POST('/api/v1/roles', {
				body: { name }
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
				return error(flatten<typeof CreateRoleSchema>(error_.issues).nested);
			}

			return error(error_);
		}
	});

export async function createRole(_: ActionResult<null>, formData: FormData): Promise<ActionResult<null>> {
	const result = handleSessionResult(await runCreateRole({ data: formData }));
	if (result.ok) await invalidateRoutes();
	return result;
}
