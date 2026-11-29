import { createServerClient } from '@/lib/openAPIServer';
import { ADMIN_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME } from '@/utils/auth';
import { broadcastIdentityChange } from '@/utils/sessionExpiry';
import { createServerFn } from '@tanstack/react-start';
import { getCookie, setResponseHeader } from '@tanstack/react-start/server';

export type LogoutState = { readonly error: string | null };

const submitLogout = createServerFn({ method: 'POST' }).handler(async (): Promise<LogoutState> => {
	try {
		const tokens = new Set([getCookie(SESSION_COOKIE_NAME), getCookie(ADMIN_SESSION_COOKIE_NAME)]);
		for (const sessionToken of tokens) {
			if (!sessionToken) continue;
			// Keep both browser cookies until every represented session has been revoked.
			const client = createServerClient({ sessionToken, acceptCookies: false });
			const { error, response } = await client.POST('/api/v1/auth/logout');
			if (!response.ok)
				return { error: error?.message ?? 'The server could not revoke your session. Please retry.' };
		}
	} catch {
		return { error: 'Failed to connect to the server. Please try again later.' };
	}
	setResponseHeader(
		'Set-Cookie',
		[SESSION_COOKIE_NAME, ADMIN_SESSION_COOKIE_NAME].flatMap(name => [
			`${name}=; Max-Age=0; Path=/; HttpOnly`,
			`${name}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=None; Partitioned`
		])
	);
	return { error: null };
});

export async function logout(_: LogoutState): Promise<LogoutState> {
	const result = await submitLogout();
	if (!result.error) {
		broadcastIdentityChange();
		window.location.assign('/auth/login');
	}
	return result;
}
