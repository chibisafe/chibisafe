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
		const { files, quarantineFiles, mediaCleanup } = await import('@/db/schema/files.ts');
		const { isMediaAvailable } = await import('@/util/mediaAvailability.ts');
		const file = db
			.insert(files)
			.values({ uuid: 'sample', identifier: 'sample', filename: 'sample.jpg', path: 'uploads/sample.jpg' })
			.returning()
			.get()!;
		const available = () => [file.filename, 'thumbnails/sample.webp', 'thumbnails/sample.webm'].map(isMediaAvailable);
		expect(available()).toEqual([true, true, true]);
		db.insert(quarantineFiles)
			.values({ file_id: file.id, uuid: 'q', identifier: 'q', filename: 'q.jpg', path: 'uploads/quarantine/q.jpg' })
			.run();
		expect(available()).toEqual([false, false, false]);
		db.delete(quarantineFiles).where(eq(quarantineFiles.file_id, file.id)).run();
		expect(available()).toEqual([true, true, true]);
		db.delete(files).where(eq(files.id, file.id)).run();
		expect(available()).toEqual([false, false, false]);
		expect(
			db
				.select()
				.from(mediaCleanup)
				.all()
				.map((entry) => entry.path)
				.sort(),
		).toEqual([
			'uploads/quarantine/q.jpg',
			'uploads/sample.jpg',
			'uploads/thumbnails/sample.webm',
			'uploads/thumbnails/sample.webp',
		]);
	} finally {
		db.$client.close();
		delete process.env.DATABASE_FILE;
		rmSync(directory, { recursive: true, force: true });
	}
});
