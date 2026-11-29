import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getModerationTargets } from './fileModeration';

test('moderation requires permission and splits only known selected files by quarantine state', () => {
	const files = [
		{ uuid: 'normal', quarantineFile: null },
		{
			uuid: 'quarantined',
			quarantineFile: {
				reason: null,
				createdAt: '2026-09-28',
				uuid: 'quarantined',
				identifier: 'id',
				filename: 'file.png'
			}
		}
	];
	assert.deepEqual(getModerationTargets(['normal', 'quarantined'], files, false), { quarantine: [], restore: [] });
	assert.deepEqual(getModerationTargets(['normal', 'quarantined', 'unknown'], files, true), {
		quarantine: ['normal'],
		restore: ['quarantined']
	});
	assert.deepEqual(getModerationTargets(['normal'], files, true), { quarantine: ['normal'], restore: [] });
	assert.deepEqual(getModerationTargets(['quarantined'], files, true), { quarantine: [], restore: ['quarantined'] });
});
