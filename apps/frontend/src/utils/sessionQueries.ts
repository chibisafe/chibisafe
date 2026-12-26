import type { Viewer } from '@/utils/adminAccess';
import type { paths } from '@/utils/openapiSchema';
import type { Client, Middleware } from 'openapi-fetch';

export class SessionExpiredError extends Error {
	constructor() {
		super('Your session has expired. Please sign in again.');
		this.name = 'SessionExpiredError';
	}
}

export function retryApiQuery(failureCount: number, error: Error, limit = 3) {
	return !(error instanceof SessionExpiredError) && failureCount < limit;
}

export function sessionMiddleware(onUnauthorized: () => void): Middleware {
	return {
		async onResponse({ response }) {
			if (response.status === 401) {
				try {
					await response.body?.cancel();
				} catch {
					// A disconnected response still establishes that the session was rejected.
				}
				onUnauthorized();
				throw new SessionExpiredError();
			}
		}
	};
}

// Keep authentication failure distinct from permission, network and server errors.
export async function loadViewer(client: Client<paths>, hasAdminSession = false): Promise<Viewer | null> {
	const { data, error, response } = await client.GET('/api/v1/users/me');
	if (response.status === 401) return null;
	if (error || !data) throw new Error(error?.message ?? 'Unable to load your account. Please try again.');
	return {
		uuid: data.uuid,
		...(data.roles?.some(role => role.name === 'admin') ? { isAdmin: true } : {}),
		username: data.username,
		permissions: data.permissions,
		impersonating: data.impersonating,
		hasAdminSession
	};
}
