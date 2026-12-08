import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test';

import { migrate } from '@/db/runMigrations.ts';
import { fileMembershipsPostResponseSchema } from '@/schemas/fileMemberships.ts';
import { folderPostShareResponseSchema } from '@/schemas/folders.ts';
import { MCP_UPLOAD_MAX_BYTES, mcpUploadResponseSchema } from '@/schemas/mcpUpload.ts';
import { statisticsGetResponseSchema } from '@/schemas/statistics.ts';
import { z } from '@/schemas/zod.ts';
import { downloadUpload, UploadDownloadError } from '@/util/downloadUpload.ts';

vi.mock('@/util/downloadUpload.ts', async (original) => ({
	...(await original<typeof import('@/util/downloadUpload.ts')>()),
	downloadUpload: vi.fn(),
}));
vi.mock('@/util/processFile.ts', async (original) => ({
	...(await original<typeof import('@/util/processFile.ts')>()),
	schedulePostProcessing: vi.fn(),
}));

const directory = mkdtempSync(join(tmpdir(), 'files-mcp-workflows-'));
const origin = 'https://files.example.com';
const previousDatabase = process.env.DATABASE_FILE;
const previousOrigin = process.env.PUBLIC_ORIGIN;
let app: Awaited<ReturnType<(typeof import('@/app.ts'))['buildApp']>>;
let db: (typeof import('@/db/db.ts'))['db'];
let client: Client;
let address: string;
let ownerId: number;
let otherId: number;
let sessionId: number;
let clientId: string;

const entity = z.object({ uuid: z.string() });
const collection = z.object({ count: z.number(), results: z.array(entity) });
const share = folderPostShareResponseSchema.extend({ url: z.url() });
const textResult = z.object({ content: z.array(z.object({ type: z.literal('text'), text: z.string() })).min(1) });

async function connect(scopes: string[]) {
	const oauth = await import('@/services/oauth.ts');
	const verifier = randomBytes(32).toString('base64url');
	const nonce = oauth.createOAuthConsent({
		client_id: clientId,
		session_id: sessionId,
		redirect_uri: 'https://chat.example.com/callback',
		resource: `${origin}/api/mcp`,
		scopes,
		challenge: oauth.pkceChallenge(verifier),
		state: null,
	});
	const decision = oauth.decideOAuthConsent({ nonce, sessionId, userId: ownerId, approve: true, scopes });
	const code = new URL(decision.redirect).searchParams.get('code');
	if (!code) throw new Error('Missing authorization code');
	const tokens = oauth.exchangeOAuthToken({
		kind: 'code',
		clientId,
		code,
		verifier,
		redirectUri: 'https://chat.example.com/callback',
		resource: `${origin}/api/mcp`,
	});
	const connected = new Client({ name: 'workflow-tests', version: '1.0.0' });
	await connected.connect(
		new StreamableHTTPClientTransport(new URL('/api/mcp', address), {
			requestInit: { headers: { authorization: `Bearer ${tokens.access_token}` } },
		}),
	);
	return { client: connected, token: tokens.access_token };
}

async function data<Schema extends z.ZodType>(
	schema: Schema,
	name: string,
	args: object = {},
	connected = client,
): Promise<z.output<Schema>> {
	const result = await connected.callTool({ name, arguments: args });
	expect(result.isError, JSON.stringify(result)).not.toBe(true);
	const text = textResult.parse(result).content[0]!.text;
	return schema.parse(result.structuredContent ?? JSON.parse(text));
}
const createFolder = (name: string) => data(entity, 'folders_create', { body: { name } });
const createTag = (name: string) => data(entity, 'tags_create', { body: { name } });
const search = (body: object, query: object = {}) => data(collection, 'files_search', { body, query });
const folderFiles = (uuid: string) =>
	data(collection, 'folders_list_files', { params: { uuid }, query: { limit: 1_000 } });
const updateMembership = (
	targetType: 'folder' | 'tag',
	operation: 'add' | 'remove',
	targetUuid: string,
	fileUuids: string[],
) =>
	data(fileMembershipsPostResponseSchema, targetType === 'folder' ? 'folders_update_files' : 'tags_update_files', {
		body: { targetType, operation, targetUuids: [targetUuid], fileUuids },
	});

async function seedFile(uuid: string, options: { date?: Date; mime?: string; userId?: number } = {}) {
	const { files, fileMetadata } = await import('@/db/schema/files.ts');
	const file = db
		.insert(files)
		.values({
			uuid,
			identifier: uuid,
			filename: `${uuid}.png`,
			path: join(directory, `${uuid}.png`),
			user_id: options.userId ?? ownerId,
			created_at: options.date ?? new Date('2020-01-01'),
		})
		.returning()
		.get()!;
	db.insert(fileMetadata)
		.values({
			file_id: file.id,
			uuid: `${uuid}-metadata`,
			original_filename: `${uuid}.png`,
			size: 1,
			hash: uuid,
			mime_type: options.mime ?? 'image/png',
			processing_status: 'skipped',
		})
		.run();
	return uuid;
}

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	process.env.PUBLIC_ORIGIN = origin;
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const { users } = await import('@/db/schema/users.ts');
	ownerId = db
		.insert(users)
		.values({ uuid: 'workflow-owner', username: 'workflow_owner', password: 'hash' })
		.returning()
		.get()!.id;
	otherId = db
		.insert(users)
		.values({ uuid: 'workflow-other', username: 'workflow_other', password: 'hash' })
		.returning()
		.get()!.id;
	const { assignAppRoleToUser, ensureAdminAppRole } = await import('@/services/role.ts');
	assignAppRoleToUser(ownerId, (await ensureAdminAppRole()).id);
	sessionId = (await import('@/services/session.ts')).createSession(ownerId, null, null)!.id;
	clientId = (await import('@/services/oauth.ts')).registerOAuthClient({
		name: 'Workflow client',
		redirectUris: ['https://chat.example.com/callback'],
	}).id;
	app = await (await import('@/app.ts')).buildApp();
	address = await app.listen({ port: 0, host: '127.0.0.1' });
	({ client } = await connect(['files:read', 'folders:read', 'folders:write', 'tags:read', 'tags:write']));
}, 30_000);

afterAll(async () => {
	await client?.close();
	if (app) await app.close();
	else db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	if (previousDatabase === undefined) delete process.env.DATABASE_FILE;
	else process.env.DATABASE_FILE = previousDatabase;
	if (previousOrigin === undefined) delete process.env.PUBLIC_ORIGIN;
	else process.env.PUBLIC_ORIGIN = previousOrigin;
});

test('library statistics expose the REST aggregates as structured MCP data and enforce every read scope', async () => {
	await seedFile('statistics-own');
	await seedFile('statistics-foreign', { userId: otherId });
	const result = await client.callTool({ name: 'statistics_get', arguments: { query: { topLimit: 1 } } });
	expect(result.isError, JSON.stringify(result)).toBe(false);
	const statistics = statisticsGetResponseSchema.parse(result.structuredContent);
	expect(statistics.summary.totalFiles).toBe(1);
	expect(statistics.summary.totalBytes).toBe(1);
	expect(statistics.largestFiles.map((file) => file.uuid)).toEqual(['statistics-own']);
	expect(JSON.parse(textResult.parse(result).content[0]!.text)).toEqual(statistics);
	const tool = (await client.listTools()).tools.find((item) => item.name === 'statistics_get');
	expect(tool?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
	expect(tool?.outputSchema).toBeDefined();
	const docs = await app.inject({ url: '/api/docs/json' });
	expect(docs.statusCode).toBe(200);
	expect(docs.json().paths['/api/v1/statistics'].get.responses['200']).toBeDefined();
	expect(docs.json().paths['/api/v1/admin/statistics'].get.responses['200']).toBeDefined();
	for (const scopes of [
		['files:read', 'folders:read', 'tags:read'],
		['files:read'],
		['folders:read', 'tags:read'],
		['files:read', 'tags:read'],
	]) {
		const scoped = await connect(scopes);
		try {
			const response = await app.inject({
				url: '/api/v1/statistics?topLimit=1',
				headers: { authorization: `Bearer ${scoped.token}` },
			});
			const instanceStatistics = await app.inject({
				url: '/api/v1/admin/statistics',
				headers: { authorization: `Bearer ${scoped.token}` },
			});
			expect(instanceStatistics.statusCode).toBe(401);
			const called = await scoped.client.callTool({ name: 'statistics_get', arguments: { query: { topLimit: 1 } } });
			if (scopes.length === 3) {
				expect(response.statusCode, response.body).toBe(200);
				expect(statisticsGetResponseSchema.parse(response.json()).summary).toEqual(statistics.summary);
				expect(called.isError).toBe(false);
				expect(statisticsGetResponseSchema.parse(called.structuredContent)).toEqual(response.json());
			} else {
				expect(response.statusCode).toBe(403);
				expect(called.isError).toBe(true);
				expect(called._meta?.['mcp/www_authenticate']).toBeDefined();
			}
		} finally {
			await scoped.client.close();
		}
	}
	const invalid = await client.callTool({ name: 'statistics_get', arguments: { query: { topLimit: 21 } } });
	expect(invalid.isError).toBe(true);
});

test('find a folder and return usable public share URLs with or without expiry, then revoke them in chat', async () => {
	const folder = await createFolder('Share from chat');
	const found = await data(collection, 'folders_list', { query: { query: 'Share from chat' } });
	expect(found.results.map((item) => item.uuid)).toEqual([folder.uuid]);
	for (const body of [{}, { expiresAt: null }, { expiresAt: new Date(Date.now() + 86_400_000).toISOString() }]) {
		const created = await data(share, 'folders_create_share', { params: { uuid: folder.uuid }, body });
		expect(created.url).toBe(`${origin}/api/v1/folders/public/${created.identifier}`);
		expect(created.expiresAt).toBe(body.expiresAt ?? null);
		expect((await app.inject({ method: 'GET', url: `/api/v1/folders/public/${created.identifier}` })).statusCode).toBe(
			200,
		);
		const listed = await data(z.object({ shares: z.array(share) }), 'folders_list_shares', {
			params: { uuid: folder.uuid },
		});
		expect(listed.shares.some((item) => item.url === created.url)).toBe(true);
		const updated = await data(share, 'folders_update_share', {
			params: { uuid: folder.uuid, shareUuid: created.uuid },
			body: { expiresAt: null },
		});
		expect(updated.url).toBe(created.url);
		expect(updated.expiresAt).toBeNull();
		const removed = await client.callTool({
			name: 'folders_delete_share',
			arguments: { params: { uuid: folder.uuid, shareUuid: created.uuid } },
		});
		expect(removed.isError).not.toBe(true);
		expect((await app.inject({ method: 'GET', url: `/api/v1/folders/public/${created.identifier}` })).statusCode).toBe(
			404,
		);
	}
});

test('tag every image in a folder across search pages and mutation batches while leaving videos and documents alone', async () => {
	const folder = await createFolder('Images to tag');
	const tag = await createTag('Batch image tag');
	const images: string[] = [];
	for (let index = 0; index < 205; index++) images.push(await seedFile(`workflow-image-${index}`));
	const others = [
		await seedFile('workflow-video', { mime: 'video/mp4' }),
		await seedFile('workflow-document', { mime: 'application/pdf' }),
	];
	const all = [...images, ...others];
	for (let offset = 0; offset < all.length; offset += 200)
		await updateMembership('folder', 'add', folder.uuid, all.slice(offset, offset + 200));
	const selected: string[] = [];
	for (let offset = 0; offset < images.length; offset += 100) {
		const page = await search({ folderUuid: folder.uuid, type: 'image', sort: 'oldest' }, { limit: 100, offset });
		expect(page.count).toBe(205);
		selected.push(...page.results.map((item) => item.uuid));
	}
	expect(new Set(selected)).toEqual(new Set(images));
	for (let offset = 0; offset < selected.length; offset += 200)
		await updateMembership('tag', 'add', tag.uuid, selected.slice(offset, offset + 200));
	const tagged = await data(collection, 'tags_list_files', { params: { uuid: tag.uuid }, query: { limit: 1_000 } });
	expect(new Set(tagged.results.map((item) => item.uuid))).toEqual(new Set(images));
	expect((await folderFiles(folder.uuid)).count).toBe(207);
});

test('place exactly the latest ten own uploads into a folder using upload order before pagination', async () => {
	const folder = await createFolder('Latest ten uploads');
	const files: string[] = [];
	for (let index = 0; index < 12; index++)
		files.push(await seedFile(`workflow-latest-${index}`, { date: new Date(Date.now() + index * 1_000) }));
	await seedFile('workflow-newest-other-user', { date: new Date(Date.now() + 100_000), userId: otherId });
	const latest = await data(collection, 'files_list', { query: { scope: 'personal', sort: 'newest', limit: 10 } });
	expect(latest.results.map((item) => item.uuid)).toEqual(files.slice(2).reverse());
	await updateMembership(
		'folder',
		'add',
		folder.uuid,
		latest.results.map((item) => item.uuid),
	);
	expect(new Set((await folderFiles(folder.uuid)).results.map((item) => item.uuid))).toEqual(new Set(files.slice(2)));
});

test('select an inclusive UTC date range and add only those uploads to a folder', async () => {
	const folder = await createFolder('Date range uploads');
	const dates = [
		'2024-02-29T23:59:59.999Z',
		'2024-03-01T00:00:00.000Z',
		'2024-03-10T12:00:00.000Z',
		'2024-03-31T23:59:59.999Z',
		'2024-04-01T00:00:00.000Z',
	];
	const files: string[] = [];
	for (const [index, date] of dates.entries())
		files.push(await seedFile(`workflow-range-${index}`, { date: new Date(date) }));
	const matches = await search({
		query: 'workflow-range-',
		dateFrom: '2024-03-01',
		dateTo: '2024-03-31',
		sort: 'oldest',
	});
	expect(matches.results.map((item) => item.uuid)).toEqual(files.slice(1, 4));
	await updateMembership(
		'folder',
		'add',
		folder.uuid,
		matches.results.map((item) => item.uuid),
	);
	expect(new Set((await folderFiles(folder.uuid)).results.map((item) => item.uuid))).toEqual(
		new Set(files.slice(1, 4)),
	);
});

test('move tagged images into and out of a folder while retaining other folder memberships and originals', async () => {
	const source = await createFolder('Tagged source');
	const destination = await createFolder('Tagged destination');
	const tag = await createTag('Move these images');
	const images = [
		await seedFile('workflow-tagged-1'),
		await seedFile('workflow-tagged-2'),
		await seedFile('workflow-tagged-3'),
	];
	const video = await seedFile('workflow-tagged-video', { mime: 'video/mp4' });
	const untagged = await seedFile('workflow-untagged');
	await updateMembership('tag', 'add', tag.uuid, [...images, video]);
	await updateMembership('folder', 'add', source.uuid, [...images, video, untagged]);
	const selected = await search({ tagUuids: [tag.uuid], type: 'image', folderUuid: source.uuid });
	expect(new Set(selected.results.map((item) => item.uuid))).toEqual(new Set(images));
	await updateMembership('folder', 'add', destination.uuid, images);
	expect((await folderFiles(source.uuid)).count).toBe(5);
	expect((await folderFiles(destination.uuid)).count).toBe(3);
	const collected: string[] = [];
	for (let offset = 0; offset < images.length; offset += 2) {
		const page = await search({ folderUuid: source.uuid, tagUuids: [tag.uuid], type: 'image' }, { limit: 2, offset });
		collected.push(...page.results.map((item) => item.uuid));
	}
	await updateMembership('folder', 'remove', source.uuid, collected);
	expect(new Set((await folderFiles(source.uuid)).results.map((item) => item.uuid))).toEqual(
		new Set([video, untagged]),
	);
	expect(new Set((await folderFiles(destination.uuid)).results.map((item) => item.uuid))).toEqual(new Set(images));
	await updateMembership('folder', 'remove', destination.uuid, images);
	expect((await folderFiles(destination.uuid)).count).toBe(0);
	for (const uuid of images) expect((await data(entity, 'files_get', { params: { uuid } })).uuid).toBe(uuid);
});

test('delete a folder from chat, revoking its shares while preserving the contained files', async () => {
	const folder = await createFolder('Delete from chat');
	const uuid = await seedFile('workflow-preserved-original');
	await updateMembership('folder', 'add', folder.uuid, [uuid]);
	const createdShare = await data(share, 'folders_create_share', { params: { uuid: folder.uuid }, body: {} });
	const deleted = await client.callTool({ name: 'folders_delete', arguments: { params: { uuid: folder.uuid } } });
	expect(deleted.isError).not.toBe(true);
	expect((await client.callTool({ name: 'folders_get', arguments: { params: { uuid: folder.uuid } } })).isError).toBe(
		true,
	);
	expect((await data(entity, 'files_get', { params: { uuid } })).uuid).toBe(uuid);
	expect(
		(await app.inject({ method: 'GET', url: `/api/v1/folders/public/${createdShare.identifier}` })).statusCode,
	).toBe(404);
});

test('folder and tag writes stay separately scoped, including direct REST calls with a changed target type', async () => {
	const folder = await createFolder('Scope checked folder');
	const tag = await createTag('Scope checked tag');
	const uuid = await seedFile('workflow-scope-checked');
	for (const allowed of ['folder', 'tag'] as const) {
		const scoped = await connect([allowed === 'folder' ? 'folders:write' : 'tags:write']);
		try {
			const ownTool = allowed === 'folder' ? 'folders_update_files' : 'tags_update_files';
			const otherTool = allowed === 'folder' ? 'tags_update_files' : 'folders_update_files';
			const listed = (await scoped.client.listTools()).tools.map((tool) => tool.name);
			expect(listed).toContain(ownTool);
			expect(listed).toContain(otherTool);
			const otherCall = await scoped.client.callTool({ name: otherTool, arguments: {} });
			expect(otherCall.isError).toBe(true);
			expect(JSON.stringify(otherCall._meta?.['mcp/www_authenticate'])).toContain(
				allowed === 'folder' ? 'tags:write' : 'folders:write',
			);
			const body = {
				targetType: allowed,
				operation: 'add',
				targetUuids: [allowed === 'folder' ? folder.uuid : tag.uuid],
				fileUuids: [uuid],
			};
			await data(fileMembershipsPostResponseSchema, ownTool, { body }, scoped.client);
			expect(
				(
					await scoped.client.callTool({
						name: ownTool,
						arguments: { body: { ...body, targetType: allowed === 'folder' ? 'tag' : 'folder' } },
					})
				).isError,
			).toBe(true);
			const denied = await app.inject({
				method: 'POST',
				url: '/api/v1/file-memberships',
				headers: { authorization: `Bearer ${scoped.token}` },
				payload: {
					...body,
					targetType: allowed === 'folder' ? 'tag' : 'folder',
					targetUuids: [allowed === 'folder' ? tag.uuid : folder.uuid],
				},
			});
			expect(denied.statusCode).toBe(403);
		} finally {
			await scoped.client.close();
		}
	}
});

test('membership tools report partial failures and enforce ownership instead of claiming complete success', async () => {
	const folder = await createFolder('Partial membership');
	const own = await seedFile('workflow-partial-own');
	const foreign = await seedFile('workflow-partial-foreign', { userId: otherId });
	const result = await client.callTool({
		name: 'folders_update_files',
		arguments: {
			body: {
				targetType: 'folder',
				operation: 'add',
				targetUuids: [folder.uuid],
				fileUuids: [own, foreign, 'missing-file'],
			},
		},
	});
	expect(result.isError).toBe(true);
	const response = fileMembershipsPostResponseSchema.parse(result.structuredContent);
	expect(response.results).toMatchObject([
		{
			status: 'partial',
			succeededFileUuids: [own],
			failed: [
				{ fileUuid: foreign, code: 'FILE_FORBIDDEN' },
				{ fileUuid: 'missing-file', code: 'FILE_NOT_FOUND' },
			],
		},
	]);
	expect((await folderFiles(folder.uuid)).results.map((item) => item.uuid)).toEqual([own]);
	const readonly = await connect(['folders:read', 'tags:read', 'files:read']);
	try {
		expect(
			(
				await readonly.client.callTool({
					name: 'folders_update_files',
					arguments: {
						body: { targetType: 'folder', operation: 'remove', targetUuids: [folder.uuid], fileUuids: [own] },
					},
				})
			).isError,
		).toBe(true);
		expect((await folderFiles(folder.uuid)).count).toBe(1);
	} finally {
		await readonly.client.close();
	}
});

test('file read tools return absolute image URLs in file, search, folder, tag, and cover results', async () => {
	const folder = await createFolder('Renderable image folder');
	const tag = await createTag('Renderable image tag');
	const uuid = await seedFile('workflow-renderable-image');
	await updateMembership('folder', 'add', folder.uuid, [uuid]);
	await updateMembership('tag', 'add', tag.uuid, [uuid]);
	const image = entity.extend({ url: z.url().nullable(), imageUrl: z.url().nullable() });
	const expectedUrl = `${origin}/api/media/${uuid}.png`;
	const detail = await data(image, 'files_get', { params: { uuid } });
	expect(detail.url).toBe(expectedUrl);
	expect(detail.imageUrl).toBe(expectedUrl);
	const images = z.object({ results: z.array(image) });
	for (const [name, args] of [
		['files_search', { body: { query: uuid } }],
		['files_list', { query: { limit: 1_000 } }],
		['folders_list_files', { params: { uuid: folder.uuid } }],
		['tags_list_files', { params: { uuid: tag.uuid } }],
	] satisfies [string, object][]) {
		const response = await data(images, name, args);
		expect(response.results.find((file) => file.uuid === uuid)).toEqual({
			uuid,
			url: expectedUrl,
			imageUrl: expectedUrl,
		});
	}
	const covers = z.object({ results: z.array(entity.extend({ coverImage: image.nullable() })) });
	for (const [name, query] of [
		['folders_list', 'Renderable image folder'],
		['tags_list', 'Renderable image tag'],
	] satisfies [string, string][]) {
		const response = await data(covers, name, { query: { query } });
		expect(response.results[0]?.coverImage).toEqual({ uuid, url: expectedUrl, imageUrl: expectedUrl });
	}
});

test('MCP image URLs resolve to original image bytes without OAuth headers on the public media route', async () => {
	const uuid = `mcp-render-${randomBytes(8).toString('hex')}`;
	await seedFile(uuid);
	const root = fileURLToPath(new URL('../../../../uploads/', import.meta.url));
	mkdirSync(root, { recursive: true });
	const path = join(root, `${uuid}.png`);
	const png = Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1ZkAAAAASUVORK5CYII=',
		'base64',
	);
	writeFileSync(path, png, { flag: 'wx' });
	try {
		const file = await data(entity.extend({ imageUrl: z.url() }), 'files_get', { params: { uuid } });
		const url = new URL(file.imageUrl);
		expect(url.origin).toBe(origin);
		const response = await fetch(new URL(url.pathname, address));
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toContain('image/png');
		expect(Buffer.from(await response.arrayBuffer())).toEqual(png);
	} finally {
		rmSync(path, { force: true });
	}
});

test('non-images have no image URL, quarantined files have no media URLs, and unowned files stay inaccessible', async () => {
	const document = await seedFile('workflow-url-document', { mime: 'application/pdf' });
	const result = await data(entity.extend({ url: z.url(), imageUrl: z.null() }), 'files_get', {
		params: { uuid: document },
	});
	expect(result.url).toBe(`${origin}/api/media/${document}.png`);
	const uuid = await seedFile('workflow-url-quarantine');
	const { files, quarantineFiles } = await import('@/db/schema/files.ts');
	const file = db
		.select()
		.from(files)
		.all()
		.find((row) => row.uuid === uuid)!;
	db.insert(quarantineFiles)
		.values({
			file_id: file.id,
			uuid: `${uuid}-quarantine`,
			identifier: `${uuid}-quarantine`,
			filename: `${uuid}-quarantine.png`,
			path: join(directory, `${uuid}-quarantine.png`),
		})
		.run();
	const unavailable = entity.extend({ url: z.null(), imageUrl: z.null() });
	expect((await data(unavailable, 'files_get', { params: { uuid } })).uuid).toBe(uuid);
	const searched = await data(z.object({ results: z.array(unavailable) }), 'files_search', { body: { query: uuid } });
	expect(searched.results.map((item) => item.uuid)).toEqual([uuid]);
	const foreign = await seedFile('workflow-url-other-owner', { userId: otherId });
	const denied = await client.callTool({ name: 'files_get', arguments: { params: { uuid: foreign } } });
	expect(denied.isError).toBe(true);
	expect(JSON.stringify(denied)).not.toContain(`${origin}/api/media/${foreign}.png`);
});

const uploadReference = {
	file: {
		download_url: 'https://downloads.example.com/attachment?secret=temporary',
		file_id: 'chat-file-1',
		file_name: 'chat.png',
	},
};
const uploaded = mcpUploadResponseSchema.extend({ url: z.url().nullable(), imageUrl: z.url().nullable() });

test('upload a chat attachment, return an image URL, deduplicate retries, and organize the result', async () => {
	const scoped = await connect(['files:upload']);
	const png = Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1ZkAAAAASUVORK5CYII=',
		'base64',
	);
	const paths: string[] = [];
	vi.mocked(downloadUpload).mockImplementation(async ({ path, maxBytes }) => {
		expect(maxBytes).toBe(MCP_UPLOAD_MAX_BYTES);
		paths.push(path);
		writeFileSync(path, png);
	});
	const sourceDetails = {
		sourceCreatorUrl: 'https://artist.example/chat',
		sourceTitle: 'Chat artwork',
		sourceNotes: 'Supplied through MCP',
		sourcePublishedDate: '2024-02-29',
	};
	let filename: string | undefined;
	try {
		const tools = (await scoped.client.listTools()).tools;
		const uploadTool = tools.find((tool) => tool.name === 'files_upload');
		expect(uploadTool).toBeDefined();
		expect(uploadTool?._meta?.['openai/fileParams']).toEqual(['file']);
		expect(uploadTool?.annotations).toMatchObject({ readOnlyHint: false, openWorldHint: true, destructiveHint: false });
		expect(uploadTool?.inputSchema.properties?.file).toMatchObject({
			required: ['download_url', 'file_id'],
			properties: {
				download_url: { type: 'string' },
				file_id: { type: 'string' },
				file_name: { type: 'string' },
				mime_type: { type: 'string' },
			},
		});
		const result = await data(
			uploaded,
			'files_upload',
			{ ...uploadReference, sourceCreator: 'Chat artist', ...sourceDetails },
			scoped.client,
		);
		filename = result.filename;
		expect(result.fileMetadata).toEqual({ size: png.length, mimeType: 'image/png' });
		expect(result.imageUrl).toBe(`${origin}/api/media/${result.filename}`);
		expect(result.url).toBe(result.imageUrl);
		const duplicate = await data(
			uploaded,
			'files_upload',
			{ ...uploadReference, sourceCreator: 'Chat artist', ...sourceDetails },
			scoped.client,
		);
		expect(duplicate.uuid).toBe(result.uuid);
		const { schedulePostProcessing } = await import('@/util/processFile.ts');
		expect(schedulePostProcessing).toHaveBeenCalledTimes(1);
		const detail = await data(
			z.object({
				fileMetadata: z.object({
					source: z.null(),
					sourceCreator: z.string(),
					sourceCreatorUrl: z.string(),
					sourceTitle: z.string(),
					sourceNotes: z.string(),
					sourcePublishedDate: z.string(),
				}),
			}),
			'files_get',
			{
				params: { uuid: result.uuid },
			},
		);
		expect(detail.fileMetadata.source).toBeNull();
		expect(detail.fileMetadata.sourceCreator).toBe('Chat artist');
		expect(detail.fileMetadata).toMatchObject(sourceDetails);
		const revised = {
			sourceCreatorUrl: 'https://artist.example/revised',
			sourceTitle: 'Revised artwork',
			sourceNotes: 'Revised through MCP',
			sourcePublishedDate: '2020-01-02',
		};
		const writer = await connect(['files:write']);
		const updated = await data(
			z.object({
				sourceCreatorUrl: z.string(),
				sourceTitle: z.string(),
				sourceNotes: z.string(),
				sourcePublishedDate: z.string(),
			}),
			'files_update_source',
			{ params: { uuid: result.uuid }, body: revised },
			writer.client,
		);
		await writer.client.close();
		expect(updated).toMatchObject(revised);
		const reread = await data(
			z.object({
				fileMetadata: z.object({
					sourceCreatorUrl: z.string(),
					sourceTitle: z.string(),
					sourceNotes: z.string(),
					sourcePublishedDate: z.string(),
				}),
			}),
			'files_get',
			{ params: { uuid: result.uuid } },
		);
		expect(reread.fileMetadata).toEqual(revised);
		const folder = await createFolder('Uploaded from chat');
		await updateMembership('folder', 'add', folder.uuid, [result.uuid]);
		expect((await folderFiles(folder.uuid)).results.map((file) => file.uuid)).toEqual([result.uuid]);
		for (const path of paths) expect(existsSync(join(path, '..'))).toBe(false);
		expect(readFileSync(join('../../uploads', filename))).toEqual(png);
	} finally {
		if (filename) rmSync(join('../../uploads', filename), { force: true });
		await scoped.client.close();
	}
});

test('upload requires its own OAuth scope on both MCP and REST, and rejects unsafe filenames before downloading', async () => {
	vi.mocked(downloadUpload).mockClear();
	const denied = await client.callTool({ name: 'files_upload', arguments: uploadReference });
	expect(denied.isError).toBe(true);
	const scoped = await connect(['files:write']);
	const uploader = await connect(['files:upload']);
	try {
		const response = await app.inject({
			method: 'POST',
			url: '/api/v1/upload-from-url',
			headers: { authorization: `Bearer ${scoped.token}` },
			payload: uploadReference,
		});
		expect(response.statusCode).toBe(403);
		expect(
			(await app.inject({ method: 'POST', url: '/api/v1/upload-from-url', payload: uploadReference })).statusCode,
		).toBe(401);
		expect(
			(
				await uploader.client.callTool({
					name: 'files_upload',
					arguments: { ...uploadReference, filename: '../escape.png' },
				})
			).isError,
		).toBe(true);
		expect(downloadUpload).not.toHaveBeenCalled();
	} finally {
		await scoped.client.close();
		await uploader.client.close();
	}
});

test('upload honors a lower instance limit and removes partial downloads on failure', async () => {
	const { settings } = await import('@/db/schema/settings.ts');
	const { eq } = await import('drizzle-orm');
	const scoped = await connect(['files:upload']);
	db.insert(settings)
		.values({ key: 'uploadMaxSize', value: { type: 'number', value: 32 } })
		.onConflictDoUpdate({ target: settings.key, set: { value: { type: 'number', value: 32 } } })
		.run();
	let partial: string | undefined;
	vi.mocked(downloadUpload).mockImplementation(async ({ path, maxBytes }) => {
		expect(maxBytes).toBe(32);
		partial = path;
		writeFileSync(path, 'partial');
		throw new UploadDownloadError('File exceeds the upload size limit.', 413);
	});
	try {
		const response = await app.inject({
			method: 'POST',
			url: '/api/v1/upload-from-url',
			headers: { authorization: `Bearer ${scoped.token}` },
			payload: uploadReference,
		});
		expect(response.statusCode).toBe(413);
		expect(partial).toBeDefined();
		expect(existsSync(join(partial!, '..'))).toBe(false);
	} finally {
		db.delete(settings).where(eq(settings.key, 'uploadMaxSize')).run();
		await scoped.client.close();
	}
});

test('upload rejects revoked authorization after downloading and cleans temporary bytes', async () => {
	const scoped = await connect(['files:upload']);
	let downloadedPath: string | undefined;
	vi.mocked(downloadUpload).mockImplementation(async ({ path }) => {
		downloadedPath = path;
		writeFileSync(path, 'revoked upload');
		(await import('@/services/oauth.ts')).revokeOAuthToken({ token: scoped.token, clientId });
	});
	try {
		const response = await app.inject({
			method: 'POST',
			url: '/api/v1/upload-from-url',
			headers: { authorization: `Bearer ${scoped.token}` },
			payload: uploadReference,
		});
		expect(response.statusCode).toBe(403);
		expect(response.json().message).toContain('revoked');
		expect(downloadedPath).toBeDefined();
		expect(existsSync(join(downloadedPath!, '..'))).toBe(false);
	} finally {
		await scoped.client.close();
	}
});

test('upload cannot bypass account upload permissions, storage quota, or disallowed extensions', async () => {
	const { roles } = await import('@/db/schema/roles.ts');
	const { settings } = await import('@/db/schema/settings.ts');
	const { eq } = await import('drizzle-orm');
	const admin = db.select().from(roles).where(eq(roles.name, 'admin')).get()!;
	const scoped = await connect(['files:upload']);
	vi.mocked(downloadUpload).mockReset();
	const headers = { authorization: `Bearer ${scoped.token}` };
	try {
		db.update(roles).set({ can_upload_files: false }).where(eq(roles.id, admin.id)).run();
		expect(
			(await app.inject({ method: 'POST', url: '/api/v1/upload-from-url', headers, payload: uploadReference }))
				.statusCode,
		).toBe(403);
		expect(downloadUpload).not.toHaveBeenCalled();
		db.update(roles).set({ can_upload_files: true, storage_quota: 0 }).where(eq(roles.id, admin.id)).run();
		vi.mocked(downloadUpload).mockImplementation(async ({ path }) => {
			writeFileSync(path, 'unique quota constrained MCP upload');
		});
		const quota = await app.inject({
			method: 'POST',
			url: '/api/v1/upload-from-url',
			headers,
			payload: uploadReference,
		});
		expect(quota.statusCode).toBe(413);
		expect(quota.json().message).toContain('quota');
		db.update(roles).set({ storage_quota: admin.storage_quota }).where(eq(roles.id, admin.id)).run();
		db.insert(settings)
			.values({ key: 'uploadDisallowedFileExtensions', value: { type: 'array', value: ['png'] } })
			.onConflictDoUpdate({ target: settings.key, set: { value: { type: 'array', value: ['png'] } } })
			.run();
		const extension = await app.inject({
			method: 'POST',
			url: '/api/v1/upload-from-url',
			headers,
			payload: uploadReference,
		});
		expect(extension.statusCode).toBe(400);
		expect(extension.json().message).toContain('.png');
	} finally {
		db.update(roles)
			.set({ storage_quota: admin.storage_quota, can_upload_files: admin.can_upload_files })
			.where(eq(roles.id, admin.id))
			.run();
		db.delete(settings).where(eq(settings.key, 'uploadDisallowedFileExtensions')).run();
		await scoped.client.close();
	}
});

test('bounds URL uploads across accounts and IPs, and releases capacity after failures', async () => {
	const { users } = await import('@/db/schema/users.ts');
	const { assignAppRoleToUser, ensureAdminAppRole } = await import('@/services/role.ts');
	const { createSession } = await import('@/services/session.ts');
	const { SESSION_COOKIE_NAME } = await import('@/util/cookie.ts');
	const role = await ensureAdminAppRole();
	const third = db
		.insert(users)
		.values({ uuid: 'third-uploader', username: 'third_uploader', password: 'hash' })
		.returning()
		.get()!;
	assignAppRoleToUser(otherId, role.id);
	assignAppRoleToUser(third.id, role.id);
	const cookies = [ownerId, otherId, third.id].map(
		(id) => `${SESSION_COOKIE_NAME}=${createSession(id, null, null)!.token}`,
	);
	const gate = Promise.withResolvers<void>();
	const paths: string[] = [];
	vi.mocked(downloadUpload).mockImplementation(async ({ path }) => {
		paths.push(path);
		await gate.promise;
		throw new UploadDownloadError('Test download failure');
	});
	let ip = 0;
	const upload = (account: number) =>
		app
			.inject({
				method: 'POST',
				url: '/api/v1/upload-from-url',
				payload: uploadReference,
				headers: { cookie: cookies[account] },
				remoteAddress: `192.0.2.${++ip}`,
			})
			.then((response) => response);
	const pending = [upload(0), upload(0)];
	try {
		await vi.waitFor(() => expect(paths).toHaveLength(2));
		const perUser = await upload(0);
		expect(perUser.statusCode).toBe(429);
		expect(perUser.headers['retry-after']).toBe('5');
		pending.push(upload(1), upload(1));
		await vi.waitFor(() => expect(paths).toHaveLength(4));
		expect((await upload(2)).statusCode).toBe(429);
		expect(paths).toHaveLength(4);
	} finally {
		gate.resolve();
		for (const response of await Promise.all(pending)) expect(response.statusCode).toBe(400);
	}
	expect((await upload(2)).statusCode).toBe(400);
	expect((await upload(0)).statusCode).toBe(400);
	for (const path of paths) expect(existsSync(join(path, '..'))).toBe(false);
});
