import { openAPIServer } from '@/lib/openAPIServer';
import { validateRegistration } from '@/utils/account';
import { sanitizeRedirectPath } from '@/utils/auth';
import { acceptSessionCookie } from '@/utils/sessionCookie.server';
import { broadcastIdentityChange } from '@/utils/sessionExpiry';
import { createServerFn } from '@tanstack/react-start';

const submitRegistration = createServerFn({ method: 'POST' })
	.validator((data: FormData) => data)
	.handler(async ({ data }) => {
		const username = String(data.get('username') ?? '').trim();
		const password = String(data.get('password') ?? '');
		const confirmation = String(data.get('confirmation') ?? '');
		const inviteCode = String(data.get('inviteCode') ?? '').trim();
		const validation = validateRegistration(username, password, confirmation);
		if (validation) return { error: validation, redirectTo: null };
		try {
			const { error, response } = await openAPIServer.POST('/api/v1/auth/register', {
				body: { username, password, inviteCode: inviteCode || undefined }
			});
			if (error) return { error: error.message, redirectTo: null };
			if (!acceptSessionCookie(response)) {
				return {
					error: 'Your account was created, but sign-in failed. Please sign in with your new password.',
					redirectTo: null
				};
			}
			return { error: null, redirectTo: sanitizeRedirectPath(String(data.get('redirect_url') ?? '')) };
		} catch {
			return { error: 'Could not connect to the server. Please try again.', redirectTo: null };
		}
	});

export async function register(_: { error: string | null }, data: FormData) {
	const result = await submitRegistration({ data });
	if (result.redirectTo) {
		broadcastIdentityChange();
		window.location.assign(result.redirectTo);
	}
	return { error: result.error };
}
