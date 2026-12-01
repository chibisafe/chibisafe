import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vite-plus/test';
import { moveStoredFile } from '@/util/fileStorage.ts';

test('moving a stored file never overwrites an existing destination', async () => {
	const directory = mkdtempSync(join(tmpdir(), 'files-storage-'));
	try {
		const source = join(directory, 'source');
		const destination = join(directory, 'destination');
		writeFileSync(source, 'new file');
		writeFileSync(destination, 'existing file');
		await expect(moveStoredFile(source, destination)).rejects.toMatchObject({ code: 'EEXIST' });
		expect(readFileSync(source, 'utf8')).toBe('new file');
		expect(readFileSync(destination, 'utf8')).toBe('existing file');
		rmSync(destination);
		await moveStoredFile(source, destination);
		expect(existsSync(source)).toBe(false);
		expect(readFileSync(destination, 'utf8')).toBe('new file');
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});
