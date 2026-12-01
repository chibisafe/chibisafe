import { loginRedirectHref } from '@/utils/auth';

type SessionLocation = Pick<Location, 'pathname' | 'search' | 'replace'>;

export function createSessionExpiry(getLocation: () => SessionLocation | undefined) {
	const listeners = new Set<() => void>();
	let redirecting = false;
	return {
		beforeRedirect(listener: () => void) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		expire() {
			const location = getLocation();
			if (!location || redirecting || location.pathname.startsWith('/auth/')) return;
			redirecting = true;
			// Stop transports and persist recovery checkpoints before leaving this document.
			for (const listener of listeners) {
				try {
					listener();
				} catch (error) {
					console.error('Session cleanup failed', error);
				}
			}
			location.replace(loginRedirectHref(`${location.pathname}${location.search}`));
		}
	};
}

const sessionExpiry = createSessionExpiry(() => (typeof window === 'undefined' ? undefined : window.location));
export const beforeSessionRedirect = sessionExpiry.beforeRedirect;
export const expireBrowserSession = sessionExpiry.expire;

export function handleSessionResult<T>(result: T): T {
	if (result && typeof result === 'object' && 'status' in result && result.status === 401) expireBrowserSession();
	return result;
}

// Sessions are shared across tabs, but each tab has its own in-memory router/query cache.
export function broadcastIdentityChange() {
	try {
		localStorage.setItem('chibisafe:identity-changed', String(Date.now()));
	} catch {
		// The initiating tab still discards its cache through a full document navigation.
	}
}
