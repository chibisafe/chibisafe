import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';

test('public originals and previews follow committed quarantine and deletion state', async () => {
	const directory = mkdtempSync(join(tmpdir(), 'chibisafe-media-state-'));
	process.env.DATABASE_FILE = join(directory, 'test.db');
	const { db } = await import('@/db/db.ts');
	try {
		migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
		const { files, fileMetadata, quarantineFiles, mediaCleanup } = await import('@/db/schema/files.ts');
		const { filesToFolders, folders } = await import('@/db/schema/folders.ts');
		const { findVideoPreviewIdentifier, isMediaAvailable } = await import('@/util/mediaAvailability.ts');
		const file = db
			.insert(files)
			.values({ uuid: 'sample', identifier: 'sample', filename: 'legacy.mp4', path: 'uploads/legacy.mp4' })
			.returning()
			.get()!;
		const available = () => [file.filename, 'thumbnails/sample.webp', 'thumbnails/sample.webm'].map(isMediaAvailable);
		const videoPreview = () => findVideoPreviewIdentifier(file.filename);
		expect(available()).toEqual([true, true, true]);
		expect(videoPreview()).toBeUndefined();
		db.insert(fileMetadata)
			.values({
				file_id: file.id,
				uuid: 'meta',
				original_filename: 'legacy.mp4',
				mime_type: 'video/mp4',
				hash: 'sample',
				size: 1,
			})
			.run();
		expect(videoPreview()).toBe('sample');
		const folder = db
			.insert(folders)
			.values({ uuid: 'sensitive', name: 'Sensitive', is_nsfw: true })
			.returning()
			.get()!;
		db.insert(filesToFolders).values({ file_id: file.id, folder_id: folder.id }).run();
		expect(videoPreview()).toBeUndefined();
		expect(available()).toEqual([true, true, true]);
		db.update(folders).set({ is_nsfw: false }).where(eq(folders.id, folder.id)).run();
		expect(videoPreview()).toBe('sample');
		db.insert(quarantineFiles)
			.values({ file_id: file.id, uuid: 'q', identifier: 'q', filename: 'q.mp4', path: 'uploads/quarantine/q.mp4' })
			.run();
		expect(available()).toEqual([false, false, false]);
		expect(videoPreview()).toBeUndefined();
		db.delete(quarantineFiles).where(eq(quarantineFiles.file_id, file.id)).run();
		expect(available()).toEqual([true, true, true]);
		expect(videoPreview()).toBe('sample');
		db.delete(files).where(eq(files.id, file.id)).run();
		expect(available()).toEqual([false, false, false]);
		expect(videoPreview()).toBeUndefined();
		expect(
			db
				.select()
				.from(mediaCleanup)
				.all()
				.map((entry) => entry.path)
				.sort(),
		).toEqual([
			'uploads/legacy.mp4',
			'uploads/quarantine/q.mp4',
			'uploads/thumbnails/sample.webm',
			'uploads/thumbnails/sample.webp',
		]);
	} finally {
		db.$client.close();
		delete process.env.DATABASE_FILE;
		rmSync(directory, { recursive: true, force: true });
	}
});
