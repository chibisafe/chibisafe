export const SESSION_COOKIE_NAME = 'files.session_token';
export const ADMIN_SESSION_COOKIE_NAME = 'files.admin_session_token';

export function loginRedirectHref(returnPath: string) {
	return `/auth/login?redirect_url=${encodeURIComponent(sanitizeRedirectPath(returnPath))}`;
}

export function sanitizeRedirectPath(value: string | null | undefined) {
	const fallback = '/uploads';
	if (!value?.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
		return fallback;
	}

	try {
		const url = new URL(value, 'http://localhost');
		const decodedPath = decodeURIComponent(url.pathname);
		if (
			url.origin !== 'http://localhost' ||
			decodedPath.startsWith('//') ||
			decodedPath.includes('\\') ||
			/^\/auth(?:\/|$)/i.test(decodedPath)
		) {
			return fallback;
		}
		return `${url.pathname}${url.search}`;
	} catch {
		return fallback;
	}
}
