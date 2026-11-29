import { createServerClient } from '@/lib/openAPIServer';
import { accountError } from '@/utils/account';
import { ADMIN_SESSION_COOKIE_NAME } from '@/utils/auth';
import { assertImpersonationTarget } from '@/utils/impersonation';
import { isSensitiveAccountRoute, normalizeApiPath } from '@/utils/sensitiveAccountRoutes';
import { getCookie } from '@tanstack/react-start/server';
import { maxLength, nonEmpty, object, parse, pipe, string } from 'valibot';

const impersonationInput = object({ userUuid: pipe(string(), nonEmpty(), maxLength(128)) });

/** Guard browser API entry points as well as the frontend server functions. */
export async function guardAccountApi(request: Request): Promise<Response | undefined> {
	const pathname = normalizeApiPath(new URL(request.url).pathname);
	if (!isSensitiveAccountRoute(pathname) || request.method === 'OPTIONS') return;
	const client = createServerClient();
	const identity = await client.GET('/api/v1/users/me');
	if (!identity.data)
		return Response.json(
			{ message: 'Unable to verify your account.' },
			{ status: identity.response.status >= 400 ? identity.response.status : 403 }
		);
	if (pathname !== '/api/v1/auth/impersonate') {
		if (identity.data.impersonating)
			return Response.json({ message: 'Sign in with your own account to manage API keys.' }, { status: 403 });
		return;
	}
	if (request.method !== 'POST') return;
	if (
		!identity.data.permissions.canManageUsers ||
		identity.data.impersonating ||
		getCookie(ADMIN_SESSION_COOKIE_NAME)
	)
		return Response.json({ message: 'You cannot start impersonation from this account.' }, { status: 403 });
	let input: { userUuid: string };
	try {
		input = parse(impersonationInput, await request.clone().json());
	} catch {
		return Response.json({ message: 'Select a valid user.' }, { status: 400 });
	}
	if (input.userUuid === identity.data.uuid)
		return Response.json({ message: 'You are already using your own account.' }, { status: 400 });
	try {
		await assertImpersonationTarget(client, identity.data.permissions, input.userUuid);
	} catch (error) {
		return Response.json({ message: accountError(error) }, { status: 403 });
	}
}
