import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { fileSourceValues } from '@/utils/fileSource';
import { canDownloadFile, sortFiles } from './filesBrowser';

const files: FileWithFileMetadata[] = [
	{
		uuid: 'a',
		identifier: 'a',
		filename: 'file10.png',
		createdAt: '2026-09-20T00:00:00Z',
		fileMetadata: null,
		quarantineFile: null
	},
	{
		uuid: 'b',
		identifier: 'b',
		filename: 'file2.png',
		createdAt: '2026-09-25T00:00:00Z',
		fileMetadata: null,
		quarantineFile: null
	},
	{
		uuid: 'c',
		identifier: 'c',
		filename: 'stored.png',
		createdAt: '2026-09-22T00:00:00Z',
		quarantineFile: null,
		fileMetadata: {
			uuid: 'metadata',
			...fileSourceValues(),
			processingStatus: 'completed',
			originalFilename: 'Alpine.png',
			mimeType: 'image/png',
			size: 12345,
			originalWidth: null,
			originalHeight: null,
			thumbnailWidth: null,
			thumbnailHeight: null,
			hash: null,
			ip: null
		}
	}
];
const ids = (result: FileWithFileMetadata[]) => result.map(file => file.uuid);

describe('file sorting', () => {
	test('sorts by upload time in both directions without changing source data', () => {
		assert.deepEqual(ids(sortFiles(files, 'newest')), ['b', 'c', 'a']);
		assert.deepEqual(ids(sortFiles(files, 'oldest')), ['a', 'c', 'b']);
		assert.deepEqual(ids(files), ['a', 'b', 'c']);
	});
	test('uses the displayed original name and natural numeric order', () => {
		assert.deepEqual(ids(sortFiles(files, 'name')), ['c', 'b', 'a']);
		assert.deepEqual(ids(sortFiles(files, 'name-desc')), ['a', 'b', 'c']);
	});
	test('puts largest files first and handles absent metadata', () => {
		assert.deepEqual(ids(sortFiles(files, 'largest')), ['c', 'a', 'b']);
		assert.deepEqual(ids(sortFiles(files, 'smallest')), ['a', 'b', 'c']);
	});
	test('handles empty results', () => {
		assert.deepEqual(sortFiles([], 'newest'), []);
	});
});

test('download controls are available to owners, managers and public viewers unless quarantined', () => {
	const file = { ...files[0], isOwner: false };
	assert.equal(canDownloadFile(file), false);
	assert.equal(canDownloadFile(file, true), true);
	assert.equal(canDownloadFile({ ...file, isOwner: true }), true);
	assert.equal(canDownloadFile({ ...file, publicPreview: true }), true);
	const quarantineFile = { uuid: 'q', identifier: 'q', filename: 'q', reason: 'Review', createdAt: file.createdAt };
	assert.equal(canDownloadFile({ ...file, quarantineFile }, true), false);
});
