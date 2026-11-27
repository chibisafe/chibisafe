import cookie from '@fastify/cookie';
import fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { authMiddleware } from '@/middlewares/auth.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';
import { EMPTY_PERMISSIONS } from '@/util/responseMappers.ts';

const mocks = vi.hoisted(() => ({
	getApiKeyRecord: vi.fn(),
	getSessionByToken: vi.fn(),
	getUserAuthorization: vi.fn(),
	rotateSessionToken: vi.fn(),
	shouldRotateSession: vi.fn(),
}));

vi.mock('@/services/apiKey.ts', () => ({
	getApiKeyRecord: mocks.getApiKeyRecord,
}));

vi.mock('@/services/session.ts', () => ({
	getSessionByToken: mocks.getSessionByToken,
	rotateSessionToken: mocks.rotateSessionToken,
	shouldRotateSession: mocks.shouldRotateSession,
}));

vi.mock('@/util/authz.ts', async () => {
	const actual = await vi.importActual<typeof import('@/util/authz.ts')>('@/util/authz.ts');

	return {
		...actual,
		getUserAuthorization: mocks.getUserAuthorization,
	};
});

type ProbeResponse = {
	authMethod: string | null;
	apiKey: {
		id: number;
		metadata: Record<string, unknown> | null;
		name: string | null;
		scope: readonly string[] | null;
	} | null;
	impersonatedBy: number | null;
	permissions: typeof EMPTY_PERMISSIONS;
	userId: number | null;
};

const FULL_PERMISSIONS = {
	...EMPTY_PERMISSIONS,
	canManageFiles: true,
	canManageFolders: true,
	canUploadFiles: true,
};

async function buildApp(passThrough = false) {
	const app = fastify();

	await app.register(cookie);
	await app.register(async (protectedApp) => {
		await protectedApp.register(authMiddleware, { passThrough });
		protectedApp.get('/probe', async (request) => ({
			userId: request.userId ?? null,
			authMethod: request.authMethod ?? null,
			apiKey: request.apiKey ?? null,
			permissions: request.permissions ?? EMPTY_PERMISSIONS,
			impersonatedBy: request.impersonatedBy ?? null,
		}));
	});

	return app;
}

async function injectProbe(
	app: FastifyInstance,
	{
		apiKey,
		sessionToken,
	}: {
		readonly apiKey?: string;
		readonly sessionToken?: string;
	} = {},
) {
	return app.inject({
		method: 'GET',
		url: '/probe',
		headers: {
			...(apiKey ? { 'x-api-key': apiKey } : {}),
			...(sessionToken ? { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` } : {}),
		},
	});
}

describe('authMiddleware', () => {
	let app: FastifyInstance | undefined;

	beforeEach(() => {
		vi.clearAllMocks();
		app = undefined;
		mocks.getSessionByToken.mockReturnValue(null);
		mocks.getApiKeyRecord.mockReturnValue(null);
		mocks.getUserAuthorization.mockReturnValue({
			roles: [],
			storageQuota: 0,
			permissions: FULL_PERMISSIONS,
		});
		mocks.shouldRotateSession.mockReturnValue(false);
		mocks.rotateSessionToken.mockReturnValue({ token: 'rotated-token' });
	});

	afterEach(async () => {
		if (app) {
			await app.close();
		}
	});

	test('uses session auth when only a valid session cookie is present', async () => {
		app = await buildApp();
		mocks.getSessionByToken.mockReturnValue({
			id: 11,
			user_id: 7,
			impersonated_by: 3,
			created_at: new Date(),
			last_rotated_at: new Date(),
		});

		const response = await injectProbe(app, { sessionToken: 'session-token' });

		expect(response.statusCode).toBe(200);
		expect(response.json<ProbeResponse>()).toEqual({
			userId: 7,
			authMethod: 'session',
			apiKey: null,
			permissions: FULL_PERMISSIONS,
			impersonatedBy: 3,
		});
	});

	test('authenticates with a standalone api key and scopes permissions', async () => {
		app = await buildApp();
		mocks.getApiKeyRecord.mockReturnValue({
			id: 21,
			uuid: 'key-uuid',
			user_id: 42,
			name: 'CI key',
			permissions: JSON.stringify({ app: ['canManageFiles'] }),
			metadata: { source: 'test' },
		});

		const response = await injectProbe(app, { apiKey: 'files_test' });

		expect(response.statusCode).toBe(200);
		expect(response.json<ProbeResponse>()).toEqual({
			userId: 42,
			authMethod: 'api_key',
			apiKey: {
				id: 21,
				name: 'CI key',
				scope: ['canManageFiles'],
				metadata: { source: 'test' },
			},
			permissions: {
				...EMPTY_PERMISSIONS,
				canManageFiles: true,
			},
			impersonatedBy: null,
		});
		expect(mocks.getUserAuthorization).toHaveBeenCalledWith(42);
	});

	test('accepts same-user session and api key credentials', async () => {
		app = await buildApp();
		mocks.getSessionByToken.mockReturnValue({
			id: 12,
			user_id: 42,
			impersonated_by: null,
			created_at: new Date(),
			last_rotated_at: new Date(),
		});
		mocks.getApiKeyRecord.mockReturnValue({
			id: 22,
			uuid: 'key-uuid',
			user_id: 42,
			name: 'CLI key',
			permissions: JSON.stringify({ app: ['canManageFiles', 'canUploadFiles'] }),
			metadata: null,
		});

		const response = await injectProbe(app, {
			apiKey: 'files_same_user',
			sessionToken: 'session-token',
		});

		expect(response.statusCode).toBe(200);
		expect(response.json<ProbeResponse>()).toMatchObject({
			userId: 42,
			authMethod: 'api_key',
			apiKey: {
				id: 22,
				scope: ['canManageFiles', 'canUploadFiles'],
			},
			permissions: {
				...EMPTY_PERMISSIONS,
				canManageFiles: true,
				canUploadFiles: true,
			},
			impersonatedBy: null,
		});
	});

	test('rejects conflicting session and api key credentials', async () => {
		app = await buildApp();
		mocks.getSessionByToken.mockReturnValue({
			id: 13,
			user_id: 7,
			impersonated_by: null,
			created_at: new Date(),
			last_rotated_at: new Date(),
		});
		mocks.getApiKeyRecord.mockReturnValue({
			id: 23,
			uuid: 'key-uuid',
			user_id: 42,
			name: 'conflict',
			permissions: null,
			metadata: null,
		});

		const response = await injectProbe(app, {
			apiKey: 'files_conflict',
			sessionToken: 'session-token',
		});

		expect(response.statusCode).toBe(401);
		expect(response.json()).toEqual({ message: 'Unauthorized' });
	});

	test('allows anonymous requests on pass-through routes when no credentials are provided', async () => {
		app = await buildApp(true);

		const response = await injectProbe(app);

		expect(response.statusCode).toBe(200);
		expect(response.json<ProbeResponse>()).toEqual({
			userId: null,
			authMethod: 'anonymous',
			apiKey: null,
			permissions: EMPTY_PERMISSIONS,
			impersonatedBy: null,
		});
	});

	test('rejects invalid api keys even on pass-through routes', async () => {
		app = await buildApp(true);
		mocks.getApiKeyRecord.mockReturnValue(null);

		const response = await injectProbe(app, { apiKey: 'files_invalid' });

		expect(response.statusCode).toBe(401);
		expect(response.json()).toEqual({ message: 'Unauthorized' });
	});
});
