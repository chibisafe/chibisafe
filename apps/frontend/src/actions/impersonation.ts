import { createServerClient } from '@/lib/openAPIServer';
import { accountError, requireSuccess } from '@/utils/account';
import { ADMIN_SESSION_COOKIE_NAME } from '@/utils/auth';
import { assertImpersonationTarget } from '@/utils/impersonation';
import { requireOk } from '@/utils/management';
import { acceptSessionCookie } from '@/utils/sessionCookie.server';
import { SessionExpiredError, sessionMiddleware } from '@/utils/sessionQueries';
import { createServerFn } from '@tanstack/react-start';
import { getCookie } from '@tanstack/react-start/server';
import { nonEmpty, object, parse, pipe, string } from 'valibot';

function sessionClient() {
	const client = createServerClient({ includeAdminSession: true });
	client.use(sessionMiddleware(() => {}));
	return client;
}

export const startImpersonation = createServerFn({ method: 'POST' })
	.validator((data: unknown) => parse(object({ userUuid: pipe(string(), nonEmpty()) }), data))
	.handler(async ({ data }) => {
		try {
			const client = sessionClient();
			const me = requireSuccess(await client.GET('/api/v1/users/me'));
			const status = requireSuccess(await client.GET('/api/v1/auth/impersonation'));
			if (
				!me.permissions.canManageUsers ||
				me.impersonating ||
				status.canReturn ||
				getCookie(ADMIN_SESSION_COOKIE_NAME)
			)
				throw new Error('Return to your own account before starting another impersonation.');
			if (me.uuid === data.userUuid) throw new Error('You are already using your own account.');
			await assertImpersonationTarget(client, me.permissions, data.userUuid);
			const result = await client.POST('/api/v1/auth/impersonate', { body: data });
			requireOk(result);
			const backup = acceptSessionCookie(result.response, ADMIN_SESSION_COOKIE_NAME);
			const session = acceptSessionCookie(result.response);
			if (!backup || !session)
				throw new Error('The server did not return both session cookies. Reload and check your session.');
			return { error: null };
		} catch (error) {
			return { error: accountError(error), status: error instanceof SessionExpiredError ? 401 : undefined };
		}
	});

export const stopImpersonation = createServerFn({ method: 'POST' }).handler(async () => {
	try {
		const client = sessionClient();
		const status = requireSuccess(await client.GET('/api/v1/auth/impersonation'));
		if (!status.canReturn)
			throw new Error('The original session is unavailable. Sign in to your admin account again.');
		const result = await client.POST('/api/v1/auth/stop-impersonation');
		requireOk(result);
		acceptSessionCookie(result.response, ADMIN_SESSION_COOKIE_NAME);
		if (!acceptSessionCookie(result.response))
			throw new Error('The server did not restore your session. Sign in again.');
		return { error: null };
	} catch (error) {
		return { error: accountError(error), status: error instanceof SessionExpiredError ? 401 : undefined };
	}
});
