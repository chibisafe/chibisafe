import { apiFetch } from '@/utils/apiFetch';
import { ADMIN_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME } from '@/utils/auth';
import type { paths } from '@/utils/openapiSchema';
import { logServerRequest } from '@/utils/requestLogging.server';
import { backendRequestHeaders, rotatedSessionCookie } from '@/utils/serverRequestContext.server';
import { acceptSessionCookie } from '@/utils/sessionCookie.server';
import { sessionMiddleware } from '@/utils/sessionQueries';
import { getCookie } from '@tanstack/react-start/server';
import createClient from 'openapi-fetch';

export function createServerClient(
	options: {
		sessionToken?: string;
		includeAdminSession?: boolean;
		acceptCookies?: boolean;
	} = {}
) {
	const client = createClient<paths>({
		baseUrl: process.env.BASE_API_URL,
		fetch: request => logServerRequest('backend', request, () => apiFetch(request))
	});

	client.use({
		onRequest({ request }) {
			backendRequestHeaders(request.headers);
			const sessionToken =
				options.sessionToken ?? rotatedSessionCookie(SESSION_COOKIE_NAME) ?? getCookie(SESSION_COOKIE_NAME);
			const cookies: string[] = [];
			if (sessionToken) cookies.push(`${SESSION_COOKIE_NAME}=${sessionToken}`);
			if (options.includeAdminSession) {
				const backup = rotatedSessionCookie(ADMIN_SESSION_COOKIE_NAME) ?? getCookie(ADMIN_SESSION_COOKIE_NAME);
				if (backup) cookies.push(`${ADMIN_SESSION_COOKIE_NAME}=${backup}`);
			}
			request.headers.delete('Cookie');
			if (cookies.length) request.headers.set('Cookie', cookies.join('; '));
			return request;
		},
		onResponse({ response }) {
			if (options.acceptCookies !== false) {
				acceptSessionCookie(response);
				if (options.includeAdminSession) acceptSessionCookie(response, ADMIN_SESSION_COOKIE_NAME);
			}
			return response;
		}
	});

	return client;
}
const openAPIServer = createServerClient();
export const protectedAPIServer = createServerClient();
protectedAPIServer.use(sessionMiddleware(() => {}));
export { openAPIServer };
