import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';

const originalFilename = 'OrcaSlicer_Linux_AppImage_Ubuntu2404_V2.4.2.AppImage';
const testDirectory = mkdtempSync(join(tmpdir(), 'files-upload-extension-'));
const storedFilenames: string[] = [];
let db: (typeof import('@/db/db.ts'))['db'];
let finalizeUpload: (typeof import('@/util/processFile.ts'))['finalizeUpload'];

beforeAll(async () => {
	mkdirSync('../../uploads', { recursive: true });
	process.env.DATABASE_FILE = join(testDirectory, 'database.db');
	({ db } = await import('@/db/db.ts'));
	db.$client.function('files_invite_hash', (_token: string) => {
		throw new Error('Upload fixture must not contain invites');
	});
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	({ finalizeUpload } = await import('@/util/processFile.ts'));
});

afterAll(() => {
	for (const filename of storedFilenames) rmSync(`../../uploads/${filename}`, { force: true });
	db?.$client.close();
	rmSync(testDirectory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});

test('keeps the uploaded AppImage extension while detecting the ELF MIME type', async () => {
	const filePath = join(testDirectory, 'input');
	const header = Buffer.alloc(64);
	header.set([0x7f, 0x45, 0x4c, 0x46]); // ELF header
	header.set([0x41, 0x49, 0x02], 8); // AppImage type 2 marker
	writeFileSync(filePath, header);

	const result = await finalizeUpload({ tempFilePath: filePath, originalFilename });
	storedFilenames.push(result.filename);
	expect(result.isDuplicate).toBe(false);
	expect(result.filename).toBe(`${result.identifier}.AppImage`);

	const { files, fileMetadata } = await import('@/db/schema/files.ts');
	const row = db
		.select({ originalFilename: fileMetadata.original_filename, mimeType: fileMetadata.mime_type })
		.from(files)
		.innerJoin(fileMetadata, eq(fileMetadata.file_id, files.id))
		.where(eq(files.uuid, result.uuid))
		.get();
	expect(row).toEqual({ originalFilename, mimeType: 'application/x-elf' });
});

test('keeps another uploaded extension when the content detector reports a container type', async () => {
	const filePath = join(testDirectory, 'custom-archive');
	writeFileSync(filePath, Buffer.from([0x50, 0x4b, 0x03, 0x04, ...Array<number>(60).fill(0)]));

	const result = await finalizeUpload({ tempFilePath: filePath, originalFilename: 'archive.custom' });
	storedFilenames.push(result.filename);
	expect(result.isDuplicate).toBe(false);
	expect(result.filename).toBe(`${result.identifier}.custom`);

	const { files, fileMetadata } = await import('@/db/schema/files.ts');
	const row = db
		.select({ originalFilename: fileMetadata.original_filename, mimeType: fileMetadata.mime_type })
		.from(files)
		.innerJoin(fileMetadata, eq(fileMetadata.file_id, files.id))
		.where(eq(files.uuid, result.uuid))
		.get();
	expect(row).toEqual({ originalFilename: 'archive.custom', mimeType: 'application/zip' });
});
