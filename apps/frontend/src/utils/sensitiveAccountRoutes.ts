export function normalizeApiPath(pathname: string): string {
	try {
		return decodeURIComponent(pathname).toLowerCase().replace(/\/+$/, '');
	} catch {
		return pathname.toLowerCase().replace(/\/+$/, '');
	}
}

export function isSensitiveAccountRoute(pathname: string): boolean {
	const normalized = normalizeApiPath(pathname);
	return normalized === '/api/v1/auth/impersonate' || /^\/api\/v1\/users\/me\/api-keys(?:\/|$)/.test(normalized);
}
