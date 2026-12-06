import { openAPIServer } from '@/lib/openAPIServer';
import { sanitizeRedirectPath } from '@/utils/auth';
import { acceptSessionCookie } from '@/utils/sessionCookie.server';
import { broadcastIdentityChange } from '@/utils/sessionExpiry';
import { createServerFn } from '@tanstack/react-start';

export type LoginState = { readonly error: string | null; readonly requiresCode?: boolean };

const submitLogin = createServerFn({ method: 'POST' })
	.validator((data: FormData) => data)
	.handler(async ({ data: formData }) => {
		const username = formData.get('username');
		const password = formData.get('password');
		const code = formData.get('code');
		if (typeof username !== 'string' || !username.trim())
			return { error: 'Please enter your username.', redirectTo: null };
		if (typeof password !== 'string' || !password)
			return { error: 'Please enter your password.', redirectTo: null };

		try {
			const { error, response } = await openAPIServer.POST('/api/v1/auth/login', {
				body: {
					username: username.trim(),
					password,
					code: typeof code === 'string' ? code.trim() || undefined : undefined
				}
			});
			if (error)
				return {
					error: error.message,
					redirectTo: null,
					requiresCode:
						'code' in error && (error.code === 'TWO_FACTOR_REQUIRED' || error.code === 'TWO_FACTOR_INVALID')
				};
			if (!acceptSessionCookie(response))
				return { error: 'Login succeeded, but the server did not provide a session cookie.', redirectTo: null };
			return { error: null, redirectTo: sanitizeRedirectPath(formData.get('redirect_url')?.toString()) };
		} catch {
			return { error: 'Failed to connect to the server. Please try again later.', redirectTo: null };
		}
	});

export async function login(_: LoginState, formData: FormData): Promise<LoginState> {
	const result = await submitLogin({ data: formData });
	if (result.redirectTo) {
		broadcastIdentityChange();
		window.location.assign(result.redirectTo);
	}
	return { error: result.error, requiresCode: 'requiresCode' in result && result.requiresCode };
}
