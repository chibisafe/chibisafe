import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';

test('name search folds Unicode letters for files, folders, tags, and public shares', async () => {
	const directory = mkdtempSync(join(tmpdir(), 'files-unicode-search-'));
	const previousDatabase = process.env.DATABASE_FILE;
	const previousOrigin = process.env.PUBLIC_ORIGIN;
	process.env.DATABASE_FILE = join(directory, 'test.db');
	process.env.PUBLIC_ORIGIN = 'http://localhost:3001';
	const { db } = await import('@/db/db.ts');
	const { buildApp } = await import('@/app.ts');
	const { SESSION_COOKIE_NAME } = await import('@/util/cookie.ts');
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });

	const { users } = await import('@/db/schema/users.ts');
	const { files, fileMetadata } = await import('@/db/schema/files.ts');
	const { folders, filesToFolders, usersToFolders } = await import('@/db/schema/folders.ts');
	const { tags } = await import('@/db/schema/tags.ts');
	const owner = db.insert(users).values({ uuid: 'owner', username: 'owner', password: 'hash' }).returning().get()!;
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	assignAppRoleToUser(owner.id, (await ensureAdminAppRole()).id);
	const { createSession } = await import('@/services/session.ts');
	const cookie = `${SESSION_COOKIE_NAME}=${createSession(owner.id, null, null)!.token}`;

	const folderRows = db
		.insert(folders)
		.values([
			{ uuid: 'arzte-folder', name: 'Ärzte 2026', user_id: owner.id },
			{ uuid: 'ete-folder', name: 'Été photos', user_id: owner.id },
		])
		.returning()
		.all();
	for (const folder of folderRows) {
		db.insert(usersToFolders).values({ folder_id: folder.id, user_id: owner.id }).run();
	}
	const arzteFolder = folderRows.find((folder) => folder.uuid === 'arzte-folder')!;

	const fileRows = db
		.insert(files)
		.values([
			{
				uuid: 'arzte-file',
				identifier: 'arzte-file',
				filename: 'Ärzte Rechnung.txt',
				path: 'arzte-file.txt',
				user_id: owner.id,
			},
			{
				uuid: 'ete-file',
				identifier: 'ete-file',
				filename: 'ÉTÉ planning.txt',
				path: 'ete-file.txt',
				user_id: owner.id,
			},
		])
		.returning()
		.all();
	for (const file of fileRows) {
		db.insert(fileMetadata)
			.values({
				uuid: `metadata-${file.uuid}`,
				file_id: file.id,
				original_filename: file.filename,
				mime_type: 'text/plain',
				size: 10,
				hash: file.uuid,
			})
			.run();
	}
	const arzteFile = fileRows.find((file) => file.uuid === 'arzte-file')!;
	const eteFile = fileRows.find((file) => file.uuid === 'ete-file')!;
	db.insert(filesToFolders).values({ folder_id: arzteFolder.id, file_id: arzteFile.id }).run();
	db.insert(filesToFolders).values({ folder_id: arzteFolder.id, file_id: eteFile.id }).run();
	db.insert(tags)
		.values([
			{ uuid: 'osterreich-tag', name: 'Österreich', user_id: owner.id },
			{ uuid: 'ol-tag', name: 'Ölfarbe', user_id: owner.id },
		])
		.run();

	const app = await buildApp();
	try {
		const search = (query: string) =>
			app.inject({
				method: 'POST',
				url: '/api/v1/search',
				headers: { cookie },
				payload: { query },
			});
		for (const [query, uuid, filename] of [
			['ärzte', 'arzte-file', 'Ärzte Rechnung.txt'],
			['ÄRZTE', 'arzte-file', 'Ärzte Rechnung.txt'],
			['été', 'ete-file', 'ÉTÉ planning.txt'],
			['ÉTÉ', 'ete-file', 'ÉTÉ planning.txt'],
		] as const) {
			const response = await search(query);
			expect(response.statusCode, response.body).toBe(200);
			expect(response.json()).toMatchObject({ count: 1, results: [{ uuid, filename }] });
		}

		const get = (url: string, withCookie = true) =>
			app.inject({ method: 'GET', url, headers: withCookie ? { cookie } : {} });
		for (const [query, uuid] of [
			['ärzte', 'arzte-folder'],
			['été', 'ete-folder'],
		] as const) {
			const response = await get(`/api/v1/folders?query=${encodeURIComponent(query)}`);
			expect(response.statusCode, response.body).toBe(200);
			expect(response.json()).toMatchObject({ count: 1, results: [{ uuid }] });
		}
		for (const [query, uuid] of [
			['österreich', 'osterreich-tag'],
			['öl', 'ol-tag'],
		] as const) {
			const response = await get(`/api/v1/tags?query=${encodeURIComponent(query)}`);
			expect(response.statusCode, response.body).toBe(200);
			expect(response.json()).toMatchObject({ count: 1, results: [{ uuid }] });
		}

		const shareResponse = await app.inject({
			method: 'POST',
			url: '/api/v1/folders/arzte-folder/share',
			headers: { cookie },
			payload: {},
		});
		expect(shareResponse.statusCode, shareResponse.body).toBe(200);
		const share = shareResponse.json<{ identifier: string }>();
		const publicSearch = await get(
			`/api/v1/folders/public/${share.identifier}/files?query=${encodeURIComponent('ärzte')}`,
			false,
		);
		expect(publicSearch.statusCode, publicSearch.body).toBe(200);
		expect(publicSearch.json()).toMatchObject({ count: 1, results: [{ uuid: 'arzte-file' }] });
	} finally {
		await app.close();
		rmSync(directory, { recursive: true, force: true });
		if (previousDatabase === undefined) delete process.env.DATABASE_FILE;
		else process.env.DATABASE_FILE = previousDatabase;
		if (previousOrigin === undefined) delete process.env.PUBLIC_ORIGIN;
		else process.env.PUBLIC_ORIGIN = previousOrigin;
	}
}, 60_000);
