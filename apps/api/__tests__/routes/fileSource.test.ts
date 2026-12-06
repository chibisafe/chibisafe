import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(join(tmpdir(), 'files-source-'));
let app: Awaited<ReturnType<(typeof import('@/app.ts'))['buildApp']>>;
let db: (typeof import('@/db/db.ts'))['db'];
let tables: typeof import('@/db/schema/files.ts');
let ownerCookie: string;
let otherCookie: string;

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	tables = await import('@/db/schema/files.ts');
	const { users } = await import('@/db/schema/users.ts');
	const { createSession } = await import('@/services/session.ts');
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	const owner = db
		.insert(users)
		.values({ uuid: 'source-owner', username: 'owner', password: 'unused' })
		.returning()
		.get()!;
	const other = db
		.insert(users)
		.values({ uuid: 'source-other', username: 'other', password: 'unused' })
		.returning()
		.get()!;
	assignAppRoleToUser(owner.id, (await ensureAdminAppRole()).id);
	ownerCookie = `${SESSION_COOKIE_NAME}=${createSession(owner.id, null, null).token}`;
	otherCookie = `${SESSION_COOKIE_NAME}=${createSession(other.id, null, null).token}`;
	const { settings } = await import('@/db/schema/settings.ts');
	db.insert(settings)
		.values({ key: 'anonymousUploadsEnabled', value: { type: 'boolean', value: true, public: true } })
		.run();
	mkdirSync('../../uploads/tmp', { recursive: true });
	mkdirSync('../../uploads/thumbnails', { recursive: true });
	app = await (await import('@/app.ts')).buildApp();
	await app.ready();
});

afterAll(async () => {
	for (const file of db.select({ filename: tables.files.filename }).from(tables.files).all())
		rmSync(`../../uploads/${file.filename}`, { force: true });
	for (const session of db.select({ uuid: tables.uploadSessions.uuid }).from(tables.uploadSessions).all())
		rmSync(`../../uploads/chunks/${session.uuid}`, { recursive: true, force: true });
	await app?.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});

function multipart(
	content: string,
	fields: string[] = [],
	after = false,
	creators: string[] = [],
	extras: Record<string, string | string[]> = {},
) {
	const fieldParts =
		fields
			.map((source) => `--source-test\r\nContent-Disposition: form-data; name="source"\r\n\r\n${source}\r\n`)
			.join('') +
		creators
			.map((creator) => `--source-test\r\nContent-Disposition: form-data; name="sourceCreator"\r\n\r\n${creator}\r\n`)
			.join('') +
		Object.entries(extras)
			.flatMap(([key, values]) =>
				(Array.isArray(values) ? values : [values]).map(
					(value) => `--source-test\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
				),
			)
			.join('');
	const filePart = `--source-test\r\nContent-Disposition: form-data; name="file"; filename="reference.txt"\r\nContent-Type: text/plain\r\n\r\n${content}\r\n`;
	return `${after ? filePart + fieldParts : fieldParts + filePart}--source-test--\r\n`;
}
async function upload(
	content: string,
	fields: string[] = [],
	cookie = ownerCookie,
	after = false,
	creators: string[] = [],
	extras: Record<string, string | string[]> = {},
) {
	return app.inject({
		method: 'POST',
		url: '/api/v1/upload',
		headers: { cookie, 'content-type': 'multipart/form-data; boundary=source-test' },
		payload: multipart(content, fields, after, creators, extras),
	});
}
async function detail(uuid: string) {
	const response = await app.inject({ url: `/api/v1/files/${uuid}`, headers: { cookie: ownerCookie } });
	expect(response.statusCode, response.body).toBe(200);
	return response.json();
}

test.each(['/api/v1/upload', '/api/v1/bulk-upload'])('guest uploads preserve credential scope on %s', async (url) => {
	const create = await app.inject({
		method: 'POST',
		url: '/api/v1/users/me/api-keys',
		headers: { cookie: ownerCookie },
		payload: { name: 'Restricted upload fixture', scope: [] },
	});
	expect(create.statusCode).toBe(200);
	const send = (headers: Record<string, string>, content: string) =>
		app.inject({
			method: 'POST',
			url,
			headers: { ...headers, 'content-type': 'multipart/form-data; boundary=source-test' },
			payload: multipart(content),
		});
	expect((await send({ 'x-api-key': create.json<{ key: string }>().key }, url)).statusCode).toBe(401);
	expect((await send({ cookie: otherCookie }, url)).statusCode).toBe(401);
	const guestHeaders = { 'x-files-user': 'anonymous' };
	const accountChanged = await send({ ...guestHeaders, cookie: ownerCookie }, 'stale guest picker');
	expect(accountChanged.statusCode).toBe(409);
	expect(accountChanged.headers['x-files-account-changed']).toBe('true');
	for (const guest of [true, false]) {
		const response = await send(guest ? guestHeaders : { cookie: ownerCookie }, `upload-scope-${url}-${guest}`);
		expect(response.statusCode, response.body).toBe(201);
		const result = response.json();
		const { uuid } = Array.isArray(result) ? result[0] : result;
		const file = db.select().from(tables.files).where(eq(tables.files.uuid, uuid)).get();
		expect(file).toBeDefined();
		expect(file?.user_id === null).toBe(guest);
	}
});

test('multipart accepts free text before or after the file, trims it, and defaults absent/blank sources to null', async () => {
	for (const after of [false, true]) {
		const response = await upload(`multipart-${after}`, ['  Artist archive: drawing 42  '], ownerCookie, after);
		expect(response.statusCode, response.body).toBe(201);
		expect((await detail(response.json().uuid)).fileMetadata.source).toBe('Artist archive: drawing 42');
	}
	for (const fields of [[], ['   ']]) {
		const response = await upload(`empty-${fields.length}`, fields);
		expect(response.statusCode, response.body).toBe(201);
		expect((await detail(response.json().uuid)).fileMetadata.source).toBeNull();
	}
	const response = await upload('max-length', ['x'.repeat(2048)]);
	expect(response.statusCode, response.body).toBe(201);
	expect((await detail(response.json().uuid)).fileMetadata.source).toHaveLength(2048);
});

test('rejects oversized and repeated source fields without creating files', async () => {
	const count = db.select().from(tables.files).all().length;
	for (const fields of [['x'.repeat(2049)], ['one', 'two']]) {
		const response = await upload('invalid-source', fields, ownerCookie, true);
		expect(response.statusCode, response.body).toBe(400);
	}
	expect(db.select().from(tables.files).all()).toHaveLength(count);
});

test('duplicates fill an empty owner source, preserve existing sources, and never modify anonymous sources', async () => {
	const first = await upload('duplicate-owner');
	const uuid = first.json().uuid;
	await detail(uuid); // Populate the response cache before enriching the duplicate.
	const second = await upload('duplicate-owner', ['https://example.com/art/42']);
	expect(second.statusCode, second.body).toBe(200);
	expect(second.json().uuid).toBe(uuid);
	expect((await detail(uuid)).fileMetadata.source).toBe('https://example.com/art/42');
	await upload('duplicate-owner', ['different reference']);
	expect((await detail(uuid)).fileMetadata.source).toBe('https://example.com/art/42');
	const anonymous = await upload('duplicate-anonymous', [], '');
	expect(anonymous.statusCode, anonymous.body).toBe(201);
	expect((await upload('duplicate-anonymous', ['untrusted source'], '')).statusCode).toBe(200);
	const row = db
		.select({ source: tables.fileMetadata.source })
		.from(tables.fileMetadata)
		.innerJoin(tables.files, eq(tables.fileMetadata.file_id, tables.files.id))
		.where(eq(tables.files.uuid, anonymous.json().uuid))
		.get();
	expect(row?.source).toBeNull();
});

test('owners can edit and clear sources; omission preserves the value and other users cannot edit', async () => {
	const uploaded = await upload('editable', ['initial']);
	const uuid = uploaded.json().uuid;
	const patch = (payload: object, cookie = ownerCookie) =>
		app.inject({ method: 'PATCH', url: `/api/v1/files/${uuid}`, headers: { cookie }, payload });
	await detail(uuid);
	expect((await patch({ source: '  revised  ' })).json()).toMatchObject({ source: 'revised', sourceCreator: null });
	expect((await detail(uuid)).fileMetadata.source).toBe('revised');
	expect((await patch({})).json()).toMatchObject({ source: 'revised', sourceCreator: null });
	expect((await patch({ source: 'foreign' }, otherCookie)).statusCode).toBe(404);
	expect((await patch({ source: null }, '')).statusCode).toBe(401);
	for (const source of [42, {}, 'x'.repeat(2049)]) expect((await patch({ source })).statusCode).toBe(400);
	expect((await detail(uuid)).fileMetadata.source).toBe('revised');
	for (const source of [null, '   ']) {
		expect((await patch({ source })).json()).toMatchObject({ source: null, sourceCreator: null });
		expect((await detail(uuid)).fileMetadata.source).toBeNull();
	}
});

test('resumable uploads persist the source and carry it through real chunk assembly', async () => {
	const payload = {
		filename: 'session.txt',
		totalSize: 12,
		chunkSize: 6,
		source: '  https://example.com/post/123  ',
		sourceCreator: '  Session artist  ',
		sourceCreatorUrl: 'https://example.com/artist/session',
		sourceTitle: 'Session artwork',
		sourceNotes: 'Uploaded in chunks',
		sourcePublishedDate: '2024-02-29',
	};
	const created = await app.inject({
		method: 'POST',
		url: '/api/v1/upload-sessions',
		headers: { cookie: ownerCookie },
		payload,
	});
	expect(created.statusCode, created.body).toBe(201);
	const uuid = created.json().sessionUuid;
	expect(db.select().from(tables.uploadSessions).where(eq(tables.uploadSessions.uuid, uuid)).get()?.source).toBe(
		'https://example.com/post/123',
	);
	for (const [index, content] of ['first-', 'second'].entries()) {
		const response = await app.inject({
			method: 'PUT',
			url: `/api/v1/upload-sessions/${uuid}/chunks/${index}`,
			headers: { cookie: ownerCookie, 'content-type': 'multipart/form-data; boundary=source-test' },
			payload: multipart(content),
		});
		expect(response.statusCode, response.body).toBe(204);
	}
	await vi.waitFor(() =>
		expect(db.select().from(tables.uploadSessions).where(eq(tables.uploadSessions.uuid, uuid)).get()?.status).toBe(
			'completed',
		),
	);
	const metadata = db
		.select()
		.from(tables.fileMetadata)
		.where(eq(tables.fileMetadata.original_filename, 'session.txt'))
		.get();
	expect(metadata?.source).toBe('https://example.com/post/123');
	expect(metadata?.source_creator).toBe('Session artist');
	expect(metadata).toMatchObject({
		source_creator_url: 'https://example.com/artist/session',
		source_title: 'Session artwork',
		source_notes: 'Uploaded in chunks',
		source_published_date: '2024-02-29',
	});
	for (const source of [42, 'x'.repeat(2049)]) {
		const invalid = await app.inject({
			method: 'POST',
			url: '/api/v1/upload-sessions',
			headers: { cookie: ownerCookie },
			payload: { ...payload, source },
		});
		expect(invalid.statusCode, invalid.body).toBe(400);
	}
});

async function searchSource(payload: object, query = '', cookie = ownerCookie) {
	const response = await app.inject({ method: 'POST', url: `/api/v1/search${query}`, headers: { cookie }, payload });
	expect(response.statusCode, response.body).toBe(200);
	return response.json<{ count: number; results: { uuid: string }[] }>();
}

test('filtering files without folders applies before pagination and reflects membership changes', async () => {
	const source = 'folder-membership-filter';
	const expected: string[] = [];
	for (const content of ['first', 'second', 'third']) {
		const result = await upload(`folder-membership-${content}`, [source]);
		expect(result.statusCode, result.body).toBe(201);
		expected.push(result.json().uuid);
	}
	const { folders, filesToFolders } = await import('@/db/schema/folders.ts');
	const file = db.select().from(tables.files).where(eq(tables.files.uuid, expected[0]!)).get()!;
	const folder = db
		.insert(folders)
		.values({ uuid: 'folder-membership-filter', name: 'Membership filter', user_id: file.user_id! })
		.returning()
		.get()!;
	db.insert(filesToFolders).values({ file_id: file.id, folder_id: folder.id }).run();
	const filter = { withoutFolders: true, source: { kind: 'exact', value: source }, sort: 'oldest' };
	const first = await searchSource(filter, '?limit=1');
	const second = await searchSource(filter, '?limit=1&offset=1');
	expect(first.count).toBe(2);
	expect(second.count).toBe(2);
	expect([...first.results, ...second.results].map((item) => item.uuid)).toEqual(expected.slice(1));
	expect((await searchSource(filter, '', otherCookie)).count).toBe(0);
	db.delete(filesToFolders).where(eq(filesToFolders.folder_id, folder.id)).run();
	expect((await searchSource(filter, '?limit=1')).count).toBe(3);
});

test('anonymous sessions protect uploaded chunks and return the completed file to the token holder', async () => {
	const path = '/api/v1/upload-sessions';
	const payload = { filename: 'anonymous-session.txt', totalSize: 10, chunkSize: 5 };
	const created = await app.inject({ method: 'POST', url: path, payload });
	expect(created.statusCode, created.body).toBe(201);
	expect(created.headers['cache-control']).toContain('no-store');
	const { sessionUuid, sessionToken } = created.json<{ sessionUuid: string; sessionToken: string }>();
	const url = `${path}/${sessionUuid}`;
	const headers = { 'x-upload-session-token': sessionToken };
	const wrongHeaders = { 'x-upload-session-token': '0'.repeat(64) };
	const chunk = (index: number, content: string, tokenHeaders = headers) =>
		app.inject({
			method: 'PUT',
			url: `${url}/chunks/${index}`,
			headers: { ...tokenHeaders, 'content-type': 'multipart/form-data; boundary=source-test' },
			payload: multipart(content),
		});

	expect((await app.inject({ url })).statusCode).toBe(404);
	expect((await app.inject({ url, headers: wrongHeaders })).statusCode).toBe(404);
	expect((await app.inject({ method: 'DELETE', url, headers: wrongHeaders })).statusCode).toBe(404);
	expect((await chunk(0, 'anon-', wrongHeaders)).statusCode).toBe(404);
	expect(
		(await app.inject({ method: 'POST', url: path, payload: { ...payload, folderUuid: 'any-folder' } })).statusCode,
	).toBe(400);

	expect((await chunk(0, 'anon-')).statusCode).toBe(204);
	expect((await app.inject({ url, headers })).json()).toMatchObject({ status: 'pending', receivedChunks: [0] });
	const { settings } = await import('@/db/schema/settings.ts');
	const setAnonymousUploads = (value: boolean) =>
		db
			.update(settings)
			.set({ value: { type: 'boolean', value, public: true } })
			.where(eq(settings.key, 'anonymousUploadsEnabled'))
			.run();
	setAnonymousUploads(false);
	try {
		expect((await app.inject({ method: 'POST', url: path, payload })).statusCode).toBe(401);
		expect((await chunk(1, 'chunk')).statusCode).toBe(401);
	} finally {
		setAnonymousUploads(true);
	}
	expect((await chunk(1, 'chunk')).statusCode).toBe(204);
	await vi.waitFor(async () => {
		const completed = await app.inject({ url, headers });
		expect(completed.json()).toMatchObject({
			status: 'completed',
			result: { uuid: expect.any(String), identifier: expect.any(String), filename: expect.stringMatching(/\.txt$/) },
		});
		expect(readFileSync(`../../uploads/${completed.json().result.filename}`, 'utf8')).toBe('anon-chunk');
	});
	const pending = await app.inject({ method: 'POST', url: path, payload });
	const pendingResponse = pending.json<{ sessionUuid: string; sessionToken: string }>();
	expect(
		(
			await app.inject({
				method: 'DELETE',
				url: `${path}/${pendingResponse.sessionUuid}`,
				headers: { 'x-upload-session-token': pendingResponse.sessionToken },
			})
		).statusCode,
	).toBe(204);
});

test('source text is a literal case-insensitive filter and exact references distinguish post IDs and case', async () => {
	const source = 'https://browse.example/post/12';
	const first = await upload('source-search-first', [source]);
	const second = await upload('source-search-second', [`${source}3`]);
	const upper = await upload('source-search-upper', ['https://browse.example/POST/12']);
	for (const result of [first, second, upper]) expect(result.statusCode, result.body).toBe(201);
	expect((await searchSource({ source: { kind: 'contains', value: 'BROWSE.example/POST/12' } })).count).toBe(3);
	expect(await searchSource({ source: { kind: 'exact', value: source } })).toMatchObject({
		count: 1,
		results: [{ uuid: first.json().uuid }],
	});
	const artist = await upload('source-search-artist', ['Artist 100%_archive']);
	expect((await searchSource({ source: { kind: 'contains', value: '100%_' } })).results).toMatchObject([
		{ uuid: artist.json().uuid },
	]);
	expect((await searchSource({ source: { kind: 'contains', value: '%' } })).count).toBe(1);
	expect((await searchSource({ source: { kind: 'exact', value: 'Artist 100%_archive' } })).count).toBe(1);
	await upload('source-search-unicode', ['ÉOWYNの作品']);
	expect((await searchSource({ source: { kind: 'contains', value: 'éowyn' } })).count).toBe(1);
});

test('domain filters parse HTTP URLs, normalize www and case, and filter before counting and pagination', async () => {
	const matching = [];
	for (const [index, source] of [
		'https://www.Domain-Browse.example/post/1',
		'http://user:pass@domain-browse.example.:8080/post/2?ref=one',
	].entries()) {
		const result = await upload(`domain-match-${index}`, [source]);
		expect(result.statusCode, result.body).toBe(201);
		matching.push(result.json().uuid);
	}
	for (const [index, source] of [
		'https://domain-browse.example.evil.test/post/1',
		'https://other.example/domain-browse.example',
		'https://domain-browse.example@other.example/post/1',
		'https://sub.domain-browse.example/post/1',
		'ftp://domain-browse.example/post/1',
		'Artist domain-browse.example',
		'not a URL',
	].entries())
		await upload(`domain-miss-${index}`, [source]);
	const first = await searchSource({ sourceDomain: ' WWW.DOMAIN-BROWSE.EXAMPLE. ', sort: 'oldest' }, '?limit=1');
	const second = await searchSource({ sourceDomain: 'domain-browse.example', sort: 'oldest' }, '?limit=1&offset=1');
	expect(first.count).toBe(2);
	expect(second.count).toBe(2);
	expect([...first.results, ...second.results].map((file) => file.uuid)).toEqual(matching);
	expect(
		(await searchSource({ sourceDomain: 'domain-browse.example', source: { kind: 'contains', value: 'post/2' } }))
			.count,
	).toBe(1);
	const next = await searchSource({ sourceDomain: 'domain-browse.example' }, '?offset=2');
	expect(next).toEqual({ count: 2, results: [] });
});

test('source filtering preserves account and collection access and reflects edits, clears, and duplicate enrichment', async () => {
	const { users } = await import('@/db/schema/users.ts');
	const { folders, filesToFolders, usersToFolders } = await import('@/db/schema/folders.ts');
	const owner = db.select().from(users).where(eq(users.uuid, 'source-owner')).get()!;
	const other = db.select().from(users).where(eq(users.uuid, 'source-other')).get()!;
	const uploaded = await upload('source-scope', ['https://scope-browse.example/post/1'], ownerCookie, false, [
		'Scope artist',
	]);
	const uuid = uploaded.json().uuid;
	const file = db.select().from(tables.files).where(eq(tables.files.uuid, uuid)).get()!;
	const folder = db
		.insert(folders)
		.values({ uuid: 'source-shared-folder', name: 'Source folder', user_id: owner.id })
		.returning()
		.get()!;
	db.insert(usersToFolders)
		.values([
			{ user_id: owner.id, folder_id: folder.id },
			{ user_id: other.id, folder_id: folder.id },
		])
		.run();
	db.insert(filesToFolders).values({ file_id: file.id, folder_id: folder.id }).run();
	const filter = { sourceDomain: 'scope-browse.example', sourceCreator: { kind: 'exact', value: 'scope artist' } };
	expect((await searchSource(filter, '', otherCookie)).count).toBe(0);
	expect((await searchSource({ ...filter, folderUuid: folder.uuid }, '', otherCookie)).count).toBe(1);
	expect((await searchSource({ ...filter, scope: { kind: 'all' } })).count).toBe(1);
	expect((await searchSource({ ...filter, scope: { kind: 'uploader', uploaderUuid: owner.uuid } })).count).toBe(1);
	expect((await searchSource({ ...filter, scope: { kind: 'uploader', uploaderUuid: other.uuid } })).count).toBe(0);
	const { tags, filesToTags } = await import('@/db/schema/tags.ts');
	const tag = db
		.insert(tags)
		.values({ uuid: 'source-filter-tag', name: 'Source tag', user_id: owner.id })
		.returning()
		.get()!;
	db.insert(filesToTags).values({ file_id: file.id, tag_id: tag.id }).run();
	expect((await searchSource({ ...filter, scopeTagUuid: tag.uuid, query: 'reference', type: 'document' })).count).toBe(
		1,
	);
	expect((await searchSource({ ...filter, tagUuids: [tag.uuid], type: 'image' })).count).toBe(0);
	expect((await searchSource({ ...filter, dateTo: '2000-01-01' })).count).toBe(0);
	const denied = await app.inject({
		method: 'POST',
		url: '/api/v1/search',
		headers: { cookie: otherCookie },
		payload: { ...filter, scope: { kind: 'all' } },
	});
	expect(denied.statusCode).toBe(403);
	const patch = (source: string | null) =>
		app.inject({
			method: 'PATCH',
			url: `/api/v1/files/${uuid}`,
			headers: { cookie: ownerCookie },
			payload: { source },
		});
	expect((await patch('https://revised-browse.example/post/2')).statusCode).toBe(200);
	expect((await searchSource(filter)).count).toBe(0);
	expect((await searchSource({ sourceDomain: 'revised-browse.example' })).count).toBe(1);
	expect((await patch(null)).statusCode).toBe(200);
	expect((await searchSource({ sourceDomain: 'revised-browse.example' })).count).toBe(0);
	await upload('source-scope', ['https://enriched-browse.example/post/3']);
	expect((await searchSource({ sourceDomain: 'enriched-browse.example' })).count).toBe(1);
});

test('source domain filters support IPv6 hosts and reject invalid URL hostnames', async () => {
	const response = await upload('source-ipv6', ['https://[2001:db8::1]:8443/post/1']);
	expect(response.statusCode, response.body).toBe(201);
	expect((await searchSource({ sourceDomain: '[2001:db8::1]' })).results).toMatchObject([
		{ uuid: response.json().uuid },
	]);
	for (const sourceDomain of ['[invalid]', '.', '%', 'example.com:443']) {
		const result = await app.inject({
			method: 'POST',
			url: '/api/v1/search',
			headers: { cookie: ownerCookie },
			payload: { sourceDomain },
		});
		expect(result.statusCode, result.body).toBe(400);
	}
});

test('source filters reject malformed domains and filter shapes', async () => {
	for (const payload of [
		...[
			'https://example.com',
			'example.com/path',
			'example.com:80',
			'user@example.com',
			'bad host',
			'example.com?x=1',
			'example.com\\path',
		].map((sourceDomain) => ({ sourceDomain })),
		{ source: { kind: 'unknown', value: 'artist' } },
		{ source: { kind: 'contains', value: ' ' } },
		{ source: { kind: 'exact', value: 'x'.repeat(2049) } },
	]) {
		const result = await app.inject({
			method: 'POST',
			url: '/api/v1/search',
			headers: { cookie: ownerCookie },
			payload,
		});
		expect(result.statusCode, result.body).toBe(400);
	}
});

test('uploads accept an independent creator name and reject repeated or oversized creator fields', async () => {
	for (const after of [false, true]) {
		const response = await upload(`creator-multipart-${after}`, [], ownerCookie, after, ['  Aster  ']);
		expect(response.statusCode, response.body).toBe(201);
		expect((await detail(response.json().uuid)).fileMetadata).toMatchObject({ source: null, sourceCreator: 'Aster' });
	}
	for (const creators of [['x'.repeat(201)], ['one', 'two']]) {
		const response = await upload('creator-invalid', [], ownerCookie, true, creators);
		expect(response.statusCode, response.body).toBe(400);
	}
});

test('owners edit and clear source and creator independently without granting other users access', async () => {
	const response = await upload('creator-edit', ['https://creator-edit.example/post/1'], ownerCookie, false, [
		'Original artist',
	]);
	const uuid = response.json().uuid;
	const patch = (payload: object, cookie = ownerCookie) =>
		app.inject({ method: 'PATCH', url: `/api/v1/files/${uuid}`, headers: { cookie }, payload });
	await detail(uuid);
	expect((await patch({ sourceCreator: '  Éowyn  ' })).json()).toMatchObject({
		source: 'https://creator-edit.example/post/1',
		sourceCreator: 'Éowyn',
	});
	expect((await detail(uuid)).fileMetadata.sourceCreator).toBe('Éowyn');
	expect((await patch({ source: null })).json()).toMatchObject({ source: null, sourceCreator: 'Éowyn' });
	expect((await patch({})).json()).toMatchObject({ source: null, sourceCreator: 'Éowyn' });
	expect((await patch({ sourceCreator: 'other' }, otherCookie)).statusCode).toBe(404);
	for (const sourceCreator of [42, {}, 'x'.repeat(201)]) expect((await patch({ sourceCreator })).statusCode).toBe(400);
	expect((await patch({ sourceCreator: '   ' })).json()).toMatchObject({ source: null, sourceCreator: null });
	expect((await patch({ sourceCreator: 'New artist' })).statusCode).toBe(200);
	expect((await patch({ sourceCreator: null })).json()).toMatchObject({ source: null, sourceCreator: null });
});

test('duplicate uploads enrich missing creator names independently and preserve existing and anonymous metadata', async () => {
	const first = await upload('creator-duplicate', ['https://creator-duplicate.example/post/1']);
	const uuid = first.json().uuid;
	const enrich = await upload('creator-duplicate', [], ownerCookie, false, ['Aster']);
	expect(enrich.statusCode, enrich.body).toBe(200);
	expect((await detail(uuid)).fileMetadata).toMatchObject({
		source: 'https://creator-duplicate.example/post/1',
		sourceCreator: 'Aster',
	});
	await upload('creator-duplicate', ['different source'], ownerCookie, false, ['Other artist']);
	expect((await detail(uuid)).fileMetadata.sourceCreator).toBe('Aster');
	const anonymous = await upload('creator-anonymous', [], '', false, ['Anonymous artist']);
	await upload('creator-anonymous', [], '', false, ['Changed artist']);
	const row = db
		.select({ sourceCreator: tables.fileMetadata.source_creator })
		.from(tables.fileMetadata)
		.innerJoin(tables.files, eq(tables.files.id, tables.fileMetadata.file_id))
		.where(eq(tables.files.uuid, anonymous.json().uuid))
		.get();
	expect(row?.sourceCreator).toBe('Anonymous artist');
});

test('creator browsing groups matching names across sites, supports exact and partial matches, and filters before pagination', async () => {
	const expected = [];
	for (const [index, creator] of ['Éowyn', 'éowyn', 'Éowyn studio', 'Someone else'].entries()) {
		const uploaded = await upload(
			`creator-search-${index}`,
			[`https://creator-site-${index}.example/post/1`],
			ownerCookie,
			false,
			[creator],
		);
		expect(uploaded.statusCode, uploaded.body).toBe(201);
		if (index < 2) expected.push(uploaded.json().uuid);
	}
	expect((await searchSource({ sourceCreator: { kind: 'contains', value: 'ÉOWYN' } })).count).toBe(3);
	const exact = { sourceCreator: { kind: 'exact', value: 'éowyn' }, sort: 'oldest' };
	const first = await searchSource(exact, '?limit=1');
	const second = await searchSource(exact, '?limit=1&offset=1');
	expect(first.count).toBe(2);
	expect(second.count).toBe(2);
	expect([...first.results, ...second.results].map((file) => file.uuid)).toEqual(expected);
	expect((await searchSource({ ...exact, sourceDomain: 'creator-site-1.example' })).count).toBe(1);
	expect((await searchSource(exact, '', otherCookie)).count).toBe(0);
	for (const sourceCreator of [
		{ kind: 'exact', value: '' },
		{ kind: 'contains', value: 'x'.repeat(201) },
		{ kind: 'bad', value: 'Aster' },
	]) {
		const response = await app.inject({
			method: 'POST',
			url: '/api/v1/search',
			headers: { cookie: ownerCookie },
			payload: { sourceCreator },
		});
		expect(response.statusCode, response.body).toBe(400);
	}
});

const sourceExtras = {
	sourceCreatorUrl: 'https://artist.example/profile',
	sourceTitle: 'Midnight city',
	sourceNotes: 'Commissioned artwork.\nKeep the original attribution.',
	sourcePublishedDate: '2024-02-29',
};

test('multipart uploads preserve all source details before or after the file', async () => {
	for (const after of [false, true]) {
		const response = await upload(
			`source-extras-${after}`,
			['https://posts.example/123'],
			ownerCookie,
			after,
			['Aster'],
			sourceExtras,
		);
		expect(response.statusCode, response.body).toBe(201);
		expect((await detail(response.json().uuid)).fileMetadata).toMatchObject({
			...sourceExtras,
			source: 'https://posts.example/123',
			sourceCreator: 'Aster',
		});
		const listed = await app.inject({
			method: 'POST',
			url: '/api/v1/search',
			headers: { cookie: ownerCookie },
			payload: { source: { kind: 'exact', value: 'https://posts.example/123' } },
		});
		expect(listed.statusCode, listed.body).toBe(200);
		for (const file of listed.json().results) expect(file.fileMetadata).toMatchObject(sourceExtras);
	}
});

test('source details are independently editable and clearable without changing the upload date', async () => {
	const uploaded = await upload('source-extra-edit', ['https://post.example/1']);
	const uuid = uploaded.json().uuid;
	const before = await detail(uuid);
	const patch = (payload: object, cookie = ownerCookie) =>
		app.inject({ method: 'PATCH', url: `/api/v1/files/${uuid}`, headers: { cookie }, payload });
	expect((await patch({ ...sourceExtras, sourceTitle: '  Midnight city  ' })).json()).toMatchObject(sourceExtras);
	expect((await detail(uuid)).createdAt).toBe(before.createdAt);
	expect((await patch({ sourceCreator: 'Aster' })).json()).toMatchObject(sourceExtras);
	expect((await patch({ sourcePublishedDate: null })).json()).toMatchObject({
		...sourceExtras,
		sourcePublishedDate: null,
	});
	expect((await patch({ sourcePublishedDate: ' 2024-02-29 ' })).json()).toMatchObject(sourceExtras);
	expect((await patch(sourceExtras, otherCookie)).statusCode).toBe(404);
	for (const field of Object.keys(sourceExtras)) {
		const result = await patch({ [field]: '  ' });
		expect(result.statusCode, result.body).toBe(200);
		expect(result.json()[field]).toBeNull();
	}
	expect((await detail(uuid)).fileMetadata).toMatchObject({ source: 'https://post.example/1', sourceCreator: 'Aster' });
});

test('source detail validation rejects invalid dates, unsafe profile URLs, repeated fields, and oversized text', async () => {
	const uploaded = await upload('source-extra-validation');
	const uuid = uploaded.json().uuid;
	for (const payload of [
		...['2023-02-29', '2024-02-30', '2024-13-01', '2024-02-29T00:00:00Z', 'February 29', '2024-2-9'].map(
			(sourcePublishedDate) => ({ sourcePublishedDate }),
		),
		...['javascript:alert(1)', 'ftp://artist.example/profile', '/relative/profile', 'https://'].map(
			(sourceCreatorUrl) => ({ sourceCreatorUrl }),
		),
		{ sourceTitle: 'x'.repeat(501) },
		{ sourceNotes: 'x'.repeat(4001) },
		{ sourcePublishedDate: 42 },
		{ sourceCreatorUrl: true },
	]) {
		const response = await app.inject({
			method: 'PATCH',
			url: `/api/v1/files/${uuid}`,
			headers: { cookie: ownerCookie },
			payload,
		});
		expect(response.statusCode, response.body).toBe(400);
	}
	for (const extras of [
		{ sourcePublishedDate: '2023-02-29' },
		{ sourceTitle: ['one', 'two'] },
		{ sourceNotes: 'x'.repeat(4001) },
	]) {
		const response = await upload('source-extra-invalid-multipart', [], ownerCookie, true, [], extras);
		expect(response.statusCode, response.body).toBe(400);
	}
});

test('duplicate uploads fill missing source details while preserving existing and anonymous metadata', async () => {
	const first = await upload('source-extra-duplicate', [], ownerCookie, false, [], { sourceTitle: 'Keep this title' });
	const uuid = first.json().uuid;
	await upload('source-extra-duplicate', [], ownerCookie, false, [], sourceExtras);
	expect((await detail(uuid)).fileMetadata).toMatchObject({ ...sourceExtras, sourceTitle: 'Keep this title' });
	const anonymous = await upload('source-extra-anonymous', [], '', false, [], { sourceTitle: 'Anonymous title' });
	await upload('source-extra-anonymous', [], '', false, [], sourceExtras);
	const row = db
		.select()
		.from(tables.fileMetadata)
		.innerJoin(tables.files, eq(tables.files.id, tables.fileMetadata.file_id))
		.where(eq(tables.files.uuid, anonymous.json().uuid))
		.get();
	expect(row?.file_metadata).toMatchObject({
		source_title: 'Anonymous title',
		source_creator_url: null,
		source_notes: null,
		source_published_date: null,
	});
});
