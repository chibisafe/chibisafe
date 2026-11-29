import { protectedAPIServer } from '@/lib/openAPIServer';
import { invalidateRoutes } from '@/router';
import { type ActionResult, error, isFetchError, ok } from '@/utils/actions';
import { handleSessionResult } from '@/utils/sessionExpiry';
import { createServerFn } from '@tanstack/react-start';
import { ValiError, flatten, nonEmpty, nullable, object, parse, pipe, string } from 'valibot';

const CreateIpBanSchema = object({
	ip: pipe(string(), nonEmpty('Please enter an IP address.')),
	reason: nullable(string())
});

const runCreateIpBan = createServerFn({ method: 'POST' })
	.validator((data: FormData) => data)
	.handler(async ({ data }): Promise<ActionResult<null>> => {
		const formData = data;

		try {
			const { ip, reason } = parse(CreateIpBanSchema, {
				ip: formData.get('ip'),
				reason: formData.get('reason')
			});

			const { error: fetchError } = await protectedAPIServer.POST('/api/v1/ip-bans', {
				body: { ip, reason: reason ?? undefined }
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
				return error(flatten<typeof CreateIpBanSchema>(error_.issues).nested);
			}

			return error(error_);
		}
	});

export async function createIpBan(_: ActionResult<null>, formData: FormData): Promise<ActionResult<null>> {
	const result = handleSessionResult(await runCreateIpBan({ data: formData }));
	if (result.ok) await invalidateRoutes();
	return result;
}
