import { openAPIServer } from '@/lib/openAPIServer';
import { ADMIN_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME } from '@/utils/auth';
import { loadViewer } from '@/utils/sessionQueries';
import { createServerFn } from '@tanstack/react-start';
import { getCookie } from '@tanstack/react-start/server';

export const hasSession = createServerFn().handler(() => Boolean(getCookie(SESSION_COOKIE_NAME)));
export const hasAdminSession = createServerFn().handler(() => Boolean(getCookie(ADMIN_SESSION_COOKIE_NAME)));

export const getUsername = createServerFn().handler(async () => {
	try {
		const { data } = await openAPIServer.GET('/api/v1/users/me');
		return data?.username ?? null;
	} catch {
		return null;
	}
});

// Only send navigation identity to the browser, never the legacy API-key field.
export const getViewer = createServerFn().handler(async () => {
	if (!getCookie(SESSION_COOKIE_NAME)) return null;
	return loadViewer(openAPIServer, Boolean(getCookie(ADMIN_SESSION_COOKIE_NAME)));
});

export const getOptionalViewer = createServerFn().handler(async () => {
	try {
		return await getViewer();
	} catch {
		return null;
	}
});
