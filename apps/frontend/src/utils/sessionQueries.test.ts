import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import createClient from 'openapi-fetch';
import type { Viewer } from './adminAccess';
import { loginRedirectHref, sanitizeRedirectPath } from './auth';
import { searchFiles } from './libraryQueries';
import type { paths } from './openapiSchema';
import { SessionExpiredError, loadViewer, retryApiQuery, sessionMiddleware } from './sessionQueries';

const viewer: Viewer = {
	uuid: 'user',
	username: 'User',
	impersonating: false,
	hasAdminSession: false,
	isAdmin: false,
	permissions: {
		canUploadFiles: true,
		canCreateFolders: true,
		canCreateFolderLinks: true,
		canCreateTags: true,
		canManageFiles: false,
		canManageFolders: false,
		canManageTags: false,
		canManageSettings: false,
		canManageRoles: false,
		canManageUsers: false,
		canManageIPBans: false
	}
};

test('login redirect preserves local query parameters and rejects external or login-loop destinations', () => {
	const path = '/uploads?tags=one,two&settings=storage';
	const href = new URL(loginRedirectHref(path), 'https://frontend.test');
	assert.equal(href.pathname, '/auth/login');
	assert.equal(sanitizeRedirectPath(href.searchParams.get('redirect_url')), path);
	for (const unsafe of ['https://other.test', '//other.test', '/\\other.test', '/auth/login?redirect_url=/']) {
		assert.equal(loginRedirectHref(unsafe), '/auth/login?redirect_url=%2Fuploads');
	}
});

test('viewer lookup exports only the shared identity, excluding the legacy secret', async () => {
	const client = createClient<paths>({
		baseUrl: 'https://backend.test',
		fetch: async () => Response.json({ ...viewer, roles: [], apiKey: 'must-not-be-serialized' })
	});
	assert.deepEqual(await loadViewer(client), viewer);
});

test('viewer recovery hint comes from frontend cookie presence, not backend identity data', async () => {
	const client = createClient<paths>({
		baseUrl: 'https://backend.test',
		fetch: async () => Response.json({ ...viewer, roles: [], hasAdminSession: true })
	});
	assert.deepEqual(await loadViewer(client, false), viewer);
	assert.deepEqual(await loadViewer(client, true), { ...viewer, hasAdminSession: true });
});

test('only a 401 marks the viewer unauthenticated; permission, server and network failures remain errors', async () => {
	for (const status of [401, 403, 503]) {
		const client = createClient<paths>({
			baseUrl: 'https://backend.test',
			fetch: async () => Response.json({ message: `Failure ${status}` }, { status })
		});
		if (status === 401) assert.equal(await loadViewer(client), null);
		else await assert.rejects(loadViewer(client), { message: `Failure ${status}` });
	}
	const offline = createClient<paths>({
		baseUrl: 'https://backend.test',
		fetch: async () => {
			throw new TypeError('Network unavailable');
		}
	});
	await assert.rejects(loadViewer(offline), { message: 'Network unavailable' });
});

test('a browser search 401 signals login and makes no query retries, including the files retry override', async () => {
	for (const limit of [1, 3]) {
		let requests = 0;
		let redirects = 0;
		const client = createClient<paths>({
			baseUrl: 'https://backend.test',
			fetch: async () => {
				requests++;
				return Response.json({ message: 'Unauthorized' }, { status: 401 });
			}
		});
		client.use(
			sessionMiddleware(() => {
				redirects++;
			})
		);
		const queryClient = new QueryClient();
		try {
			await assert.rejects(
				queryClient.fetchQuery({
					queryKey: ['files'],
					queryFn: () =>
						searchFiles({ scope: { kind: 'personal' } }, { limit: 50, offset: 0 }, undefined, client),
					retry: (count, error) => retryApiQuery(count, error, limit),
					retryDelay: 0
				}),
				SessionExpiredError
			);
			assert.equal(requests, 1);
			assert.equal(redirects, 1);
		} finally {
			queryClient.clear();
		}
	}
});

test('browser permission and server errors keep their message without triggering login', async () => {
	for (const status of [403, 503]) {
		let redirects = 0;
		const client = createClient<paths>({
			baseUrl: 'https://backend.test',
			fetch: async () => Response.json({ message: `Failure ${status}` }, { status })
		});
		client.use(
			sessionMiddleware(() => {
				redirects++;
			})
		);
		await assert.rejects(searchFiles({}, { limit: 50, offset: 0 }, undefined, client), {
			message: `Failure ${status}`
		});
		assert.equal(redirects, 0);
	}
});
