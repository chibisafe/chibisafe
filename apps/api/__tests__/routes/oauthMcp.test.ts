import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { CallToolResultSchema, ListToolsResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { z } from '@/schemas/zod.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(join(tmpdir(), 'files-oauth-mcp-'));
const origin = 'http://localhost:3001';
const resource = `${origin}/api/mcp`;
const callback = 'https://client.example/callback';
const siteName = 'change-me';
const previousDatabase = process.env.DATABASE_FILE;
const previousOrigin = process.env.PUBLIC_ORIGIN;
let app: Awaited<ReturnType<(typeof import('@/app.ts'))['buildApp']>>;
let db: (typeof import('@/db/db.ts'))['db'];
let owner: (typeof import('@/db/schema/users.ts'))['users']['$inferSelect'];
let other: typeof owner;
let ownerCookie: string;
let otherCookie: string;
let clientId: string;
let fileUuid: string;
let rpcId = 0;

type TokenPair = ReturnType<(typeof import('@/services/oauth.ts'))['exchangeOAuthToken']>;
type Form = Record<string, string | string[]>;
type ToolResult = { isError?: boolean; content: { type: string; text?: string }[] };

const secret = () => randomBytes(32).toString('base64url');
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
function hidden(html: string, name: string) {
	const value = new RegExp(`name="${name}" value="([^"]+)"`).exec(html)?.[1];
	if (!value) throw new Error(`Missing ${name} in form: ${html.slice(0, 300)}`);
	return value;
}
function form(url: string, input: Form, options: { cookie?: string; origin?: string } = {}) {
	const payload = new URLSearchParams();
	for (const [key, value] of Object.entries(input)) {
		for (const item of typeof value === 'string' ? [value] : value) payload.append(key, item);
	}
	return app.inject({
		method: 'POST',
		url,
		payload: payload.toString(),
		headers: {
			'content-type': 'application/x-www-form-urlencoded',
			...(options.cookie ? { cookie: options.cookie } : {}),
			...(options.origin ? { origin: options.origin } : {}),
		},
	});
}
async function pending(scopes = ['files:read'], cookie = ownerCookie, registeredClient = clientId) {
	const verifier = secret();
	const query = new URLSearchParams({
		response_type: 'code',
		client_id: registeredClient,
		redirect_uri: callback,
		resource,
		scope: scopes.join(' '),
		state: 'state + /?=',
		code_challenge: createHash('sha256').update(verifier).digest('base64url'),
		code_challenge_method: 'S256',
	});
	const response = await app.inject({ method: 'GET', url: `/api/oauth/authorize?${query}`, headers: { cookie } });
	expect(response.statusCode, response.body).toBe(200);
	expect(response.headers['referrer-policy']).toBe('same-origin');
	expect(response.headers['content-security-policy']).toContain(new URL(callback).origin);
	return { verifier, nonce: hidden(response.body, 'nonce'), scopes, cookie, clientId: registeredClient, query };
}
async function approved(scopes = ['files:read'], cookie = ownerCookie, registeredClient = clientId) {
	const consent = await pending(scopes, cookie, registeredClient);
	const response = await form(
		'/api/oauth/authorize',
		{ nonce: consent.nonce, decision: 'approve', scope: scopes },
		{ cookie, origin },
	);
	expect(response.statusCode, response.body).toBe(303);
	const location = new URL(String(response.headers.location));
	expect(location.origin + location.pathname).toBe(callback);
	expect(location.searchParams.get('state')).toBe('state + /?=');
	const code = location.searchParams.get('code');
	if (!code) throw new Error(`No authorization code: ${location}`);
	return { ...consent, code };
}
function exchange(consent: Awaited<ReturnType<typeof approved>>, overrides: Form = {}) {
	return form('/api/oauth/token', {
		grant_type: 'authorization_code',
		client_id: consent.clientId,
		resource,
		code: consent.code,
		redirect_uri: callback,
		code_verifier: consent.verifier,
		...overrides,
	});
}
async function connect(scopes = ['files:read'], cookie = ownerCookie) {
	const consent = await approved(scopes, cookie);
	const response = await exchange(consent);
	expect(response.statusCode, response.body).toBe(200);
	return { ...response.json<TokenPair>(), consent };
}
function refresh(token: string, overrides: Form = {}) {
	return form('/api/oauth/token', {
		grant_type: 'refresh_token',
		client_id: clientId,
		resource,
		refresh_token: token,
		...overrides,
	});
}
function rpc(token: string, method: string, params: object = {}) {
	return app.inject({
		method: 'POST',
		url: '/api/mcp',
		headers: {
			...bearer(token),
			accept: 'application/json, text/event-stream',
			'content-type': 'application/json',
			'mcp-protocol-version': '2025-03-26',
		},
		payload: { jsonrpc: '2.0', id: ++rpcId, method, params },
	});
}
async function tool(token: string, name: string, args: object = {}) {
	const response = await rpc(token, 'tools/call', { name, arguments: args });
	expect(response.statusCode, response.body).toBe(200);
	const envelope = response.json<{ result?: ToolResult; error?: unknown }>();
	expect(envelope.error).toBeUndefined();
	if (!envelope.result) throw new Error(`No tool result: ${response.body}`);
	return envelope.result;
}
async function freshCookie(userId: number) {
	const { createSession } = await import('@/services/session.ts');
	const session = createSession(userId, null, null);
	if (!session) throw new Error('Session creation failed');
	return { cookie: `${SESSION_COOKIE_NAME}=${session.token}`, session };
}

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	process.env.PUBLIC_ORIGIN = origin;
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const { users } = await import('@/db/schema/users.ts');
	const { settings } = await import('@/db/schema/settings.ts');
	db.insert(settings)
		.values({ key: 'siteName', value: { type: 'string', value: siteName, public: true } })
		.run();
	const { files, fileMetadata } = await import('@/db/schema/files.ts');
	const { assignAppRoleToUser, ensureAdminAppRole } = await import('@/services/role.ts');
	owner = db
		.insert(users)
		.values({ uuid: 'oauth-owner', username: 'oauth-owner', password: 'hash' })
		.returning()
		.get()!;
	other = db
		.insert(users)
		.values({ uuid: 'oauth-other', username: 'oauth-other', password: 'hash' })
		.returning()
		.get()!;
	assignAppRoleToUser(owner.id, (await ensureAdminAppRole()).id);
	ownerCookie = (await freshCookie(owner.id)).cookie;
	otherCookie = (await freshCookie(other.id)).cookie;
	fileUuid = 'oauth-file';
	const file = db
		.insert(files)
		.values({
			user_id: owner.id,
			uuid: fileUuid,
			identifier: 'oauth-fixture',
			filename: 'oauth-fixture.txt',
			path: join(directory, 'fixture.txt'),
		})
		.returning()
		.get()!;
	db.insert(fileMetadata)
		.values({
			file_id: file.id,
			uuid: 'oauth-metadata',
			original_filename: 'oauth-fixture.txt',
			size: 8,
			hash: 'fixture-hash',
			mime_type: 'text/plain',
			processing_status: 'skipped',
			source: 'https://source.example/original',
		})
		.run();
	app = await (await import('@/app.ts')).buildApp();
	await app.ready();
	const registration = await app.inject({
		method: 'POST',
		url: '/api/oauth/register',
		payload: {
			client_name: 'Integration <script>alert(1)</script>',
			redirect_uris: [callback],
			token_endpoint_auth_method: 'none',
		},
	});
	expect(registration.statusCode, registration.body).toBe(201);
	clientId = registration.json<{ client_id: string }>().client_id;
}, 30_000);

afterAll(async () => {
	if (app) await app.close(); // buildApp closes SQLite and ExifTool.
	else db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	if (previousDatabase === undefined) delete process.env.DATABASE_FILE;
	else process.env.DATABASE_FILE = previousDatabase;
	if (previousOrigin === undefined) delete process.env.PUBLIC_ORIGIN;
	else process.env.PUBLIC_ORIGIN = previousOrigin;
});

test('unauthenticated MCP challenges point to usable OAuth and resource metadata', async () => {
	const response = await rpc('invalid', 'tools/list');
	expect(response.statusCode).toBe(401);
	expect(response.headers['www-authenticate']).toContain(`${origin}/.well-known/oauth-protected-resource/api/mcp`);
	for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/api/mcp']) {
		const metadata = await app.inject({ method: 'GET', url: path });
		expect(metadata.statusCode).toBe(200);
		expect(metadata.json()).toMatchObject({
			resource,
			authorization_servers: [origin],
			bearer_methods_supported: ['header'],
			resource_name: siteName,
		});
	}
	const metadata = (await app.inject({ method: 'GET', url: '/.well-known/oauth-authorization-server' })).json();
	expect(metadata).toMatchObject({
		issuer: origin,
		code_challenge_methods_supported: ['S256'],
		token_endpoint: `${origin}/api/oauth/token`,
		registration_endpoint: `${origin}/api/oauth/register`,
	});
});

test('registration rejects unsafe redirects and authorization sends signed-out users through login', async () => {
	for (const redirect of [
		'https://client.example/callback#fragment',
		'https://client.example/*',
		'http://client.example/callback',
	]) {
		const response = await app.inject({
			method: 'POST',
			url: '/api/oauth/register',
			payload: { redirect_uris: [redirect] },
		});
		expect(response.statusCode, response.body).toBe(400);
	}
	const consent = await pending();
	const response = await app.inject({ method: 'GET', url: `/api/oauth/authorize?${consent.query}` });
	expect(response.statusCode).toBe(303);
	const login = new URL(String(response.headers.location), origin);
	expect(login.origin).toBe(origin);
	expect(login.pathname).toBe('/auth/login');
	expect(login.searchParams.get('redirect_url')).toBe(`/api/oauth/authorize?${consent.query}`);
	expect(response.headers['cache-control']).toBe('no-store');
});

test('form PKCE exchange issues usable tokens and durable storage contains hashes instead of secrets', async () => {
	const consent = await pending(['files:read', 'folders:read']);
	const page = await app.inject({
		method: 'GET',
		url: `/api/oauth/authorize?${consent.query}`,
		headers: { cookie: ownerCookie },
	});
	expect(page.body).toContain('&lt;script&gt;');
	expect(page.body).toContain(`<title>Connect to ${siteName}</title>`);
	expect(page.body).not.toContain('<script>alert');
	const connection = await connect(['files:read']);
	expect(connection.token_type).toBe('Bearer');
	expect(connection.access_token).not.toBe(connection.refresh_token);
	expect(
		(await app.inject({ method: 'GET', url: '/api/v1/files', headers: bearer(connection.access_token) })).statusCode,
	).toBe(200);
	const { oauthTokens, oauthCodes, oauthConsents } = await import('@/db/schema/oauth.ts');
	expect(
		db
			.select()
			.from(oauthTokens)
			.where(eq(oauthTokens.hash, hash(connection.access_token)))
			.get()?.kind,
	).toBe('access');
	expect(
		db
			.select()
			.from(oauthTokens)
			.where(eq(oauthTokens.hash, hash(connection.refresh_token)))
			.get()?.kind,
	).toBe('refresh');
	expect(
		db
			.select()
			.from(oauthCodes)
			.where(eq(oauthCodes.hash, hash(connection.consent.code)))
			.get(),
	).toBeDefined();
	expect(
		db
			.select()
			.from(oauthConsents)
			.where(eq(oauthConsents.hash, hash(consent.nonce)))
			.get(),
	).toBeDefined();
	const stored = JSON.stringify({
		tokens: db.select().from(oauthTokens).all(),
		codes: db.select().from(oauthCodes).all(),
		consents: db.select().from(oauthConsents).all(),
	});
	for (const value of [
		connection.access_token,
		connection.refresh_token,
		connection.consent.code,
		connection.consent.verifier,
		consent.nonce,
	])
		expect(stored).not.toContain(value);
});

test('read-only connections discover upload and write scope requirements without gaining execution access', async () => {
	const connection = await connect(['files:read']);
	const response = await rpc(connection.access_token, 'tools/list');
	expect(response.statusCode, response.body).toBe(200);
	const { tools } = ListToolsResultSchema.parse(response.json().result);
	expect(tools.map((item) => item.name)).toEqual(expect.arrayContaining(['files_list', 'files_get', 'files_search']));
	for (const [name, scope] of [
		['files_upload', 'files:upload'],
		['files_update_source', 'files:write'],
		['folders_create', 'folders:write'],
	]) {
		const descriptor = tools.find((item) => item.name === name);
		expect(descriptor, `Read-only connection must discover ${name}`).toBeDefined();
		expect(descriptor?._meta?.securitySchemes).toEqual([{ type: 'oauth2', scopes: [scope] }]);
		expect(descriptor?.annotations?.readOnlyHint).toBe(false);
		const denied = await rpc(connection.access_token, 'tools/call', { name, arguments: {} });
		const result = CallToolResultSchema.parse(denied.json().result);
		expect(result.isError).toBe(true);
		const challenge = z.array(z.string()).parse(result._meta?.['mcp/www_authenticate']);
		expect(challenge[0]).toContain(`scope="${scope}"`);
		expect(challenge[0]).toContain('error="insufficient_scope"');
		expect(challenge[0]).toContain('error_description=');
	}
	const granted = await connect(['files:read', 'folders:write']);
	const upgraded = ListToolsResultSchema.parse((await rpc(granted.access_token, 'tools/list')).json().result);
	expect(upgraded.tools.map((item) => item.name)).toEqual(tools.map((item) => item.name));
	expect(
		(await tool(granted.access_token, 'folders_create', { body: { name: 'Reauthorized folder' } })).isError,
	).not.toBe(true);
	expect((await tool(connection.access_token, 'folders_create', { body: { name: 'Still forbidden' } })).isError).toBe(
		true,
	);
	expect(tools.every((item) => item.inputSchema.type === 'object')).toBe(true);
	const { MCP_TOOLS } = await import('@/mcp/catalogue.ts');
	expect(tools.map((item) => item.name)).toEqual(MCP_TOOLS.map((item) => item.name));
	expect(new Set(MCP_TOOLS.map((item) => item.name)).size).toBe(MCP_TOOLS.length);
	for (const operation of MCP_TOOLS)
		expect(
			app.hasRoute({ method: operation.method, url: operation.path }),
			`${operation.method} ${operation.path}`,
		).toBe(true);
});

test('the official SDK client creates, reads, and updates a real folder with cache invalidation', async () => {
	const connection = await connect(['folders:read', 'folders:write']);
	const address = await app.listen({ port: 0, host: '127.0.0.1' });
	const client = new Client({ name: 'files-test', version: '1.0.0' });
	try {
		await client.connect(
			new StreamableHTTPClientTransport(new URL('/api/mcp', address), {
				requestInit: { headers: bearer(connection.access_token) },
			}),
		);
		expect((await client.listTools()).tools.some((item) => item.name === 'folders_create')).toBe(true);
		const created = await client.callTool({ name: 'folders_create', arguments: { body: { name: 'SDK folder' } } });
		expect(created.isError).not.toBe(true);
		const first = created.content;
		if (!Array.isArray(first) || !first[0] || first[0].type !== 'text' || typeof first[0].text !== 'string')
			throw new Error('Expected JSON text from folder creation');
		const folder = z.object({ uuid: z.string(), name: z.string() }).parse(JSON.parse(first[0].text));
		expect(folder.name).toBe('SDK folder');
		await client.callTool({ name: 'folders_get', arguments: { params: { uuid: folder.uuid } } });
		const updated = await client.callTool({
			name: 'folders_update',
			arguments: { params: { uuid: folder.uuid }, body: { name: 'Renamed SDK folder' } },
		});
		expect(updated.isError).not.toBe(true);
		const reread = await client.callTool({ name: 'folders_get', arguments: { params: { uuid: folder.uuid } } });
		expect(JSON.stringify(reread.content)).toContain('Renamed SDK folder');
		const browserRead = await app.inject({
			method: 'GET',
			url: `/api/v1/folders/${folder.uuid}`,
			headers: { cookie: ownerCookie },
		});
		expect(browserRead.json()).toMatchObject({ name: 'Renamed SDK folder', isOwner: true });
	} finally {
		await client.close();
	}
}, 15_000);

test('read scopes block owner mutations while allowing semantic POST search', async () => {
	const connection = await connect(['files:read', 'folders:read', 'tags:read']);
	const search = await app.inject({
		method: 'POST',
		url: '/api/v1/search',
		payload: { query: 'oauth-fixture' },
		headers: bearer(connection.access_token),
	});
	expect(search.statusCode, search.body).toBe(200);
	expect(search.body).toContain(fileUuid);
	const mutation = await app.inject({
		method: 'PATCH',
		url: `/api/v1/files/${fileUuid}`,
		payload: { source: 'https://attack.example' },
		headers: bearer(connection.access_token),
	});
	expect(mutation.statusCode).toBe(403);
	expect(mutation.headers['www-authenticate']).toContain('files:write');
	const deleted = await app.inject({
		method: 'POST',
		url: '/api/v1/files/bulk-delete',
		payload: { uuids: [fileUuid] },
		headers: bearer(connection.access_token),
	});
	expect(deleted.statusCode).toBe(403);
	const result = await tool(connection.access_token, 'files_update_source', {
		params: { uuid: fileUuid },
		body: { source: 'https://attack.example' },
	});
	expect(result.isError).toBe(true);
	expect((await tool(connection.access_token, 'files_search', { body: { query: 'oauth-fixture' } })).isError).not.toBe(
		true,
	);
});

test('write scopes retain file ownership and folder/tag membership isolation', async () => {
	const ownerConnection = await connect(['folders:write', 'tags:write']);
	const folderResponse = await app.inject({
		method: 'POST',
		url: '/api/v1/folders',
		payload: { name: 'Private folder' },
		headers: bearer(ownerConnection.access_token),
	});
	expect(folderResponse.statusCode, folderResponse.body).toBe(200);
	const folder = folderResponse.json<{ uuid: string }>();
	const tagResponse = await app.inject({
		method: 'POST',
		url: '/api/v1/tags',
		payload: { name: 'Private tag' },
		headers: bearer(ownerConnection.access_token),
	});
	expect(tagResponse.statusCode, tagResponse.body).toBe(200);
	const tag = tagResponse.json<{ uuid: string }>();
	const attacker = await connect(
		['files:read', 'files:write', 'folders:read', 'folders:write', 'tags:read', 'tags:write'],
		otherCookie,
	);
	for (const path of [`/api/v1/files/${fileUuid}`, `/api/v1/folders/${folder.uuid}`, `/api/v1/tags/${tag.uuid}`]) {
		expect((await app.inject({ method: 'GET', url: path, headers: bearer(attacker.access_token) })).statusCode).toBe(
			404,
		);
	}
	for (const [url, payload] of [
		[`/api/v1/files/${fileUuid}`, { source: 'https://attack.example' }],
		[`/api/v1/folders/${folder.uuid}`, { name: 'Stolen' }],
		[`/api/v1/tags/${tag.uuid}`, { name: 'Stolen' }],
	] satisfies [string, object][])
		expect(
			(await app.inject({ method: 'PATCH', url, payload, headers: bearer(attacker.access_token) })).statusCode,
		).toBe(404);
});

test('OAuth thumbnail regeneration stays owner-only for file managers', async () => {
	const { files } = await import('@/db/schema/files.ts');
	const otherFile = { uuid: 'other-thumbnail', identifier: 'other-thumbnail', filename: 'other-thumbnail.txt' };
	const anonymousFile = {
		uuid: 'anonymous-thumbnail',
		identifier: 'anonymous-thumbnail',
		filename: 'anonymous-thumbnail.txt',
	};
	db.insert(files)
		.values([
			{ ...otherFile, user_id: other.id, path: join(directory, otherFile.filename) },
			{ ...anonymousFile, user_id: null, path: join(directory, anonymousFile.filename) },
		])
		.run();
	const connection = await connect(['files:write']);
	const headers = bearer(connection.access_token);
	for (const uuid of [otherFile.uuid, anonymousFile.uuid, 'missing-thumbnail']) {
		const response = await app.inject({ method: 'POST', url: `/api/v1/files/${uuid}/regenerate-thumbnail`, headers });
		expect(response.statusCode, response.body).toBe(404);
	}
	const owned = await app.inject({ method: 'POST', url: `/api/v1/files/${fileUuid}/regenerate-thumbnail`, headers });
	expect(owned.statusCode).toBe(400);
	expect(owned.json().message).toBe('This file does not support thumbnails.');
	const bulk = await app.inject({
		method: 'POST',
		url: '/api/v1/files/bulk-regenerate-thumbnails',
		headers,
		payload: { uuids: [fileUuid] },
	});
	expect(bulk.statusCode).toBe(401);
});

test('consented scopes never grant account permissions the user does not hold', async () => {
	const connection = await connect(['folders:write', 'users:read'], otherCookie);
	for (const [method, url, payload] of [
		['POST', '/api/v1/folders', { name: 'Forbidden' }],
		['GET', '/api/v1/users', undefined],
	] satisfies ['POST' | 'GET', string, object | undefined][]) {
		const response = await app.inject({ method, url, payload, headers: bearer(connection.access_token) });
		expect(response.statusCode, response.body).toBe(401);
	}
});

test('code exchange verifies PKCE, client, redirect, and audience before consuming a code', async () => {
	const consent = await approved();
	for (const overrides of [
		{ code_verifier: secret() },
		{ client_id: secret() },
		{ redirect_uri: 'https://client.example/other' },
		{ resource: 'https://other.example/api/mcp' },
	]) {
		const response = await exchange(consent, overrides);
		expect(response.statusCode, response.body).toBe(400);
		expect(response.json().error).toMatch(/^invalid_(grant|target)$/);
	}
	expect((await exchange(consent)).statusCode).toBe(200);
});

test('authorization codes are single use and replay invalidates the already issued connection', async () => {
	const consent = await approved();
	const response = await exchange(consent);
	expect(response.statusCode).toBe(200);
	const tokens = response.json<TokenPair>();
	expect((await exchange(consent)).json().error).toBe('invalid_grant');
	expect((await rpc(tokens.access_token, 'tools/list')).statusCode).toBe(401);
	expect((await refresh(tokens.refresh_token)).json().error).toBe('invalid_grant');
});

test('refresh rotates secrets, rejects scope widening, and persists replay revocation before responding', async () => {
	const connection = await connect(['files:read', 'folders:read']);
	expect((await refresh(connection.refresh_token, { scope: 'files:read files:write' })).json().error).toBe(
		'invalid_scope',
	);
	const reorderedResponse = await refresh(connection.refresh_token, { scope: 'folders:read files:read' });
	expect(reorderedResponse.statusCode, reorderedResponse.body).toBe(200);
	const reordered = reorderedResponse.json<TokenPair>();
	const rotatedResponse = await refresh(reordered.refresh_token, { scope: 'files:read' });
	expect(rotatedResponse.statusCode, rotatedResponse.body).toBe(200);
	const rotated = rotatedResponse.json<TokenPair>();
	expect(rotated.refresh_token).not.toBe(connection.refresh_token);
	expect(rotated.scope).toBe('files:read');
	expect(
		(await app.inject({ method: 'GET', url: '/api/v1/folders', headers: bearer(rotated.access_token) })).statusCode,
	).toBe(403);
	expect((await refresh(rotated.refresh_token, { scope: 'files:read folders:read' })).json().error).toBe(
		'invalid_scope',
	);
	expect((await rpc(rotated.access_token, 'tools/list')).statusCode).toBe(200);
	expect((await refresh(connection.refresh_token)).json().error).toBe('invalid_grant');
	const { oauthTokens, oauthGrants } = await import('@/db/schema/oauth.ts');
	const stored = db
		.select()
		.from(oauthTokens)
		.where(eq(oauthTokens.hash, hash(rotated.access_token)))
		.get()!;
	expect(db.select().from(oauthGrants).where(eq(oauthGrants.id, stored.grant_id)).get()?.revoked_at).toEqual(
		expect.any(Number),
	);
	for (const token of [connection.access_token, rotated.access_token])
		expect((await rpc(token, 'tools/list')).statusCode).toBe(401);
	expect((await refresh(rotated.refresh_token)).json().error).toBe('invalid_grant');
});

test('consent rejects forged nonces, foreign origins, changed accounts, and another session of the same account', async () => {
	const consent = await pending();
	const secondSession = await freshCookie(owner.id);
	for (const options of [
		{ cookie: otherCookie },
		{ cookie: secondSession.cookie },
		{ cookie: ownerCookie, origin: 'https://attacker.example' },
	]) {
		const response = await form(
			'/api/oauth/authorize',
			{ nonce: consent.nonce, decision: 'approve', scope: 'files:read' },
			options,
		);
		expect(response.statusCode, response.body).toBeGreaterThanOrEqual(400);
		expect(response.headers.location).toBeUndefined();
	}
	const forged = await form(
		'/api/oauth/authorize',
		{ nonce: secret(), decision: 'approve', scope: 'files:read' },
		{ cookie: ownerCookie, origin },
	);
	expect(forged.statusCode).toBe(400);
	const success = await form(
		'/api/oauth/authorize',
		{ nonce: consent.nonce, decision: 'approve', scope: 'files:read' },
		{ cookie: ownerCookie, origin },
	);
	expect(success.statusCode, success.body).toBe(303);
	expect(
		(
			await form(
				'/api/oauth/authorize',
				{ nonce: consent.nonce, decision: 'approve', scope: 'files:read' },
				{ cookie: ownerCookie, origin },
			)
		).statusCode,
	).toBe(400);
});

test('consent denial preserves state without issuing a code and approval cannot widen requested scopes', async () => {
	const consent = await pending();
	const widening = await form(
		'/api/oauth/authorize',
		{ nonce: consent.nonce, decision: 'approve', scope: ['files:read', 'files:write'] },
		{ cookie: ownerCookie, origin },
	);
	expect(widening.statusCode).toBe(400);
	expect(widening.json().error).toBe('invalid_scope');
	const denied = await form(
		'/api/oauth/authorize',
		{ nonce: consent.nonce, decision: 'deny' },
		{ cookie: ownerCookie, origin },
	);
	expect(denied.statusCode).toBe(303);
	const location = new URL(String(denied.headers.location));
	expect(location.searchParams.get('error')).toBe('access_denied');
	expect(location.searchParams.get('state')).toBe('state + /?=');
	expect(location.searchParams.has('code')).toBe(false);
});

test('impersonation cannot authorize clients and mixed session or API-key credentials cannot use OAuth', async () => {
	const { createImpersonationSession, getSessionByToken } = await import('@/services/session.ts');
	const parent = getSessionByToken(ownerCookie.split('=')[1]!);
	const impersonated = createImpersonationSession(owner.id, other.id, parent!.id, null, null)!;
	const consent = await pending();
	const response = await app.inject({
		method: 'GET',
		url: `/api/oauth/authorize?${consent.query}`,
		headers: { cookie: `${SESSION_COOKIE_NAME}=${impersonated.token}` },
	});
	expect(response.statusCode).toBe(403);
	const connection = await connect();
	for (const credentials of [{ cookie: ownerCookie }, { 'x-api-key': 'not-a-key' }]) {
		expect(
			(
				await app.inject({
					method: 'GET',
					url: '/api/v1/files',
					headers: { ...bearer(connection.access_token), ...credentials },
				})
			).statusCode,
		).toBe(401);
	}
});

test('bearer credentials are rejected globally on unlisted authentication, key, password, and purge routes', async () => {
	const connection = await connect(Object.keys((await import('@/mcp/catalogue.ts')).MCP_SCOPES));
	for (const [method, url, payload] of [
		['POST', '/api/v1/auth/login', {}],
		['POST', '/api/v1/auth/register', {}],
		['GET', '/api/v1/auth/sessions', undefined],
		['GET', '/api/v1/users/me/api-keys', undefined],
		['PATCH', '/api/v1/users/me', { username: 'attack' }],
		['POST', `/api/v1/users/${other.uuid}/purge`, undefined],
		['POST', '/api/oauth/register', { redirect_uris: [callback] }],
	] satisfies ['POST' | 'PATCH' | 'GET', string, object | undefined][]) {
		const response = await app.inject({ method, url, payload, headers: bearer(connection.access_token) });
		expect(response.statusCode, `${method} ${url}: ${response.body}`).toBe(401);
		expect(response.headers['www-authenticate']).toContain('resource_metadata');
	}
});

test('banning the account or revoking its source login session immediately ends delegated access', async () => {
	const { users } = await import('@/db/schema/users.ts');
	const connection = await connect(['files:read'], otherCookie);
	db.update(users).set({ banned: true }).where(eq(users.id, other.id)).run();
	try {
		expect((await rpc(connection.access_token, 'tools/list')).statusCode).toBe(401);
		expect((await refresh(connection.refresh_token)).json().error).toBe('invalid_grant');
	} finally {
		db.update(users).set({ banned: false }).where(eq(users.id, other.id)).run();
	}
	const source = await freshCookie(owner.id);
	const sessionConnection = await connect(['files:read'], source.cookie);
	const revoked = await app.inject({
		method: 'DELETE',
		url: `/api/v1/auth/sessions/${source.session.id}`,
		headers: { cookie: ownerCookie },
	});
	expect(revoked.statusCode, revoked.body).toBe(204);
	expect((await rpc(sessionConnection.access_token, 'tools/list')).statusCode).toBe(401);
	expect((await refresh(sessionConnection.refresh_token)).json().error).toBe('invalid_grant');
});

test('connection management is session-owned, CSRF protected, and revokes access and refresh immediately', async () => {
	const connection = await connect();
	const { oauthTokens } = await import('@/db/schema/oauth.ts');
	const grantId = db
		.select()
		.from(oauthTokens)
		.where(eq(oauthTokens.hash, hash(connection.access_token)))
		.get()!.grant_id;
	const page = await app.inject({ method: 'GET', url: '/api/oauth/connections', headers: { cookie: ownerCookie } });
	expect(page.body).toContain(grantId);
	expect(page.body).not.toContain(connection.access_token);
	const invalid = await form(
		'/api/oauth/connections/revoke',
		{ id: grantId, nonce: '0'.repeat(64) },
		{ cookie: ownerCookie, origin },
	);
	expect(invalid.statusCode).toBe(403);
	const attackerPage = await app.inject({
		method: 'GET',
		url: '/api/oauth/connections',
		headers: { cookie: otherCookie },
	});
	expect(attackerPage.body).not.toContain(grantId);
	await form(
		'/api/oauth/connections/revoke',
		{ id: grantId, nonce: hash(`connections:${otherCookie.split('=')[1]}`) },
		{ cookie: otherCookie, origin },
	);
	expect((await rpc(connection.access_token, 'tools/list')).statusCode).toBe(200);
	const revoked = await form(
		'/api/oauth/connections/revoke',
		{ id: grantId, nonce: hidden(page.body, 'nonce') },
		{ cookie: ownerCookie, origin },
	);
	expect(revoked.statusCode).toBe(303);
	expect((await rpc(connection.access_token, 'tools/list')).statusCode).toBe(401);
	expect((await refresh(connection.refresh_token)).json().error).toBe('invalid_grant');
});

test('settings can list and revoke only the signed-in account’s connections', async () => {
	const connection = await connect();
	const list = (headers: Record<string, string> = {}) =>
		app.inject({ method: 'GET', url: '/api/v1/auth/connections', headers });
	const page = await list({ cookie: ownerCookie });
	expect(page.statusCode, page.body).toBe(200);
	const { connections, nonce } = page.json<{ connections: { id: string; scopes: string[] }[]; nonce: string }>();
	const { oauthTokens } = await import('@/db/schema/oauth.ts');
	const target = db
		.select({ id: oauthTokens.grant_id })
		.from(oauthTokens)
		.where(eq(oauthTokens.hash, hash(connection.access_token)))
		.get()!;
	expect(connections).toContainEqual(
		expect.objectContaining({ id: target.id, scopes: ['files:read'], clientName: expect.any(String) }),
	);
	expect(page.body).not.toContain(connection.access_token);
	expect((await list()).statusCode).toBe(401);
	expect((await list({ cookie: ownerCookie, 'x-api-key': 'fixture-key' })).statusCode).toBe(401);
	expect((await list({ cookie: ownerCookie, ...bearer(connection.access_token) })).statusCode).toBe(401);
	const { createImpersonationSession } = await import('@/services/session.ts');
	const parent = await freshCookie(owner.id);
	const impersonated = createImpersonationSession(owner.id, other.id, parent.session.id, null, null);
	expect((await list({ cookie: `${SESSION_COOKIE_NAME}=${impersonated!.token}` })).statusCode).toBe(403);
	const otherPage = (await list({ cookie: otherCookie })).json<{ connections: unknown[]; nonce: string }>();
	expect(otherPage.connections).not.toContainEqual(expect.objectContaining({ id: target.id }));

	const revoke = (cookie: string, formToken: string, requestOrigin = origin) =>
		app.inject({
			method: 'POST',
			url: '/api/v1/auth/connections/revoke',
			headers: { cookie, origin: requestOrigin },
			payload: { id: target.id, nonce: formToken },
		});
	expect((await revoke(ownerCookie, nonce, 'https://foreign.example')).statusCode).toBe(403);
	expect((await revoke(ownerCookie, otherPage.nonce)).statusCode).toBe(403);
	expect((await revoke(otherCookie, otherPage.nonce)).statusCode).toBe(204);
	expect((await rpc(connection.access_token, 'tools/list')).statusCode).toBe(200);
	expect((await revoke(ownerCookie, nonce)).statusCode).toBe(204);
	expect((await rpc(connection.access_token, 'tools/list')).statusCode).toBe(401);
	expect((await refresh(connection.refresh_token)).json().error).toBe('invalid_grant');
	expect((await list({ cookie: ownerCookie })).json().connections).not.toContainEqual(
		expect.objectContaining({ id: target.id }),
	);
});

test('OAuth token revocation is client-bound, idempotent, and handles unknown credentials', async () => {
	const connection = await connect();
	expect((await form('/api/oauth/revoke', { client_id: secret(), token: connection.refresh_token })).statusCode).toBe(
		200,
	);
	expect((await rpc(connection.access_token, 'tools/list')).statusCode).toBe(200);
	for (const token of [connection.refresh_token, connection.refresh_token, secret()]) {
		expect((await form('/api/oauth/revoke', { client_id: clientId, token })).statusCode).toBe(200);
	}
	expect((await rpc(connection.access_token, 'tools/list')).statusCode).toBe(401);
	expect((await refresh(connection.refresh_token)).json().error).toBe('invalid_grant');
});

test('expired consent, codes, access tokens, grants, and source sessions reject further use', async () => {
	const { oauthConsents, oauthCodes, oauthTokens, oauthGrants } = await import('@/db/schema/oauth.ts');
	const { sessions } = await import('@/db/schema/users.ts');
	const expired = Date.now() - 1_000;
	const consent = await pending();
	db.update(oauthConsents)
		.set({ expires_at: expired })
		.where(eq(oauthConsents.hash, hash(consent.nonce)))
		.run();
	expect(
		(
			await form(
				'/api/oauth/authorize',
				{ nonce: consent.nonce, decision: 'approve', scope: consent.scopes },
				{ cookie: ownerCookie, origin },
			)
		).statusCode,
	).toBe(400);
	const authorization = await approved();
	db.update(oauthCodes)
		.set({ expires_at: expired })
		.where(eq(oauthCodes.hash, hash(authorization.code)))
		.run();
	expect((await exchange(authorization)).json().error).toBe('invalid_grant');
	const connection = await connect();
	db.update(oauthTokens)
		.set({ expires_at: expired })
		.where(eq(oauthTokens.hash, hash(connection.access_token)))
		.run();
	expect((await rpc(connection.access_token, 'tools/list')).statusCode).toBe(401);
	const renewed = await refresh(connection.refresh_token);
	expect(renewed.statusCode).toBe(200);
	const tokens = renewed.json<TokenPair>();
	const credential = db
		.select()
		.from(oauthTokens)
		.where(eq(oauthTokens.hash, hash(tokens.access_token)))
		.get()!;
	db.update(oauthGrants).set({ expires_at: expired }).where(eq(oauthGrants.id, credential.grant_id)).run();
	expect((await rpc(tokens.access_token, 'tools/list')).statusCode).toBe(401);
	expect((await refresh(tokens.refresh_token)).json().error).toBe('invalid_grant');
	const source = await freshCookie(owner.id);
	const sessionBound = await connect(['files:read'], source.cookie);
	db.update(sessions)
		.set({ expires_at: new Date(expired) })
		.where(eq(sessions.id, source.session.id))
		.run();
	expect((await rpc(sessionBound.access_token, 'tools/list')).statusCode).toBe(401);
	expect((await refresh(sessionBound.refresh_token)).json().error).toBe('invalid_grant');
});

test('simultaneous code exchanges have one winner and replay revokes the resulting connection', async () => {
	const consent = await approved();
	const responses = await Promise.all([exchange(consent), exchange(consent)]);
	expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 400]);
	const winner = responses.find((response) => response.statusCode === 200)!.json<TokenPair>();
	expect((await rpc(winner.access_token, 'tools/list')).statusCode).toBe(401);
	expect((await refresh(winner.refresh_token)).json().error).toBe('invalid_grant');
});

test('expiry cleanup retains refresh replay protection for active connections', async () => {
	const connection = await connect();
	const response = await refresh(connection.refresh_token);
	expect(response.statusCode).toBe(200);
	const rotated = response.json<TokenPair>();
	(await import('@/services/oauth.ts')).cleanExpiredOAuthState();
	expect((await rpc(rotated.access_token, 'tools/list')).statusCode).toBe(200);
	expect((await refresh(connection.refresh_token)).json().error).toBe('invalid_grant');
	expect((await rpc(rotated.access_token, 'tools/list')).statusCode).toBe(401);
});

test('OAuth cleanup expires abandoned registrations and retains recent clients', async () => {
	const { registerOAuthClient, cleanExpiredOAuthState, getOAuthClient } = await import('@/services/oauth.ts');
	const { oauthClients } = await import('@/db/schema/oauth.ts');
	const old = registerOAuthClient({ name: 'old registration', redirectUris: [callback] });
	const recent = registerOAuthClient({ name: 'new registration', redirectUris: [callback] });
	db.update(oauthClients).set({ created_at: 0 }).where(eq(oauthClients.id, old.id)).run();
	cleanExpiredOAuthState();
	expect(getOAuthClient(old.id)).toBeUndefined();
	expect(getOAuthClient(recent.id)).toBeDefined();
});
