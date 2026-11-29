import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLibraryCommand } from '@/actions/library';

test('library mutations reject excessive work before any backend operation', () => {
	const files = Array.from({ length: 1001 }, (_, index) => `file-${index}`);
	assert.throws(() => parseLibraryCommand({ operation: 'files', action: 'delete', uuids: files }));
	assert.throws(() =>
		parseLibraryCommand({
			operation: 'membership',
			kind: 'tags',
			action: 'add',
			targets: files.slice(0, 101),
			files: files.slice(0, 100)
		})
	);
	assert.throws(() =>
		parseLibraryCommand({
			operation: 'membership-batch',
			changes: Array.from({ length: 11 }, () => ({
				kind: 'folders',
				target: 'folder',
				action: 'add',
				files: files.slice(0, 1000)
			}))
		})
	);
	const normal = {
		operation: 'membership',
		kind: 'folders',
		action: 'remove',
		targets: ['folder'],
		files: files.slice(0, 50)
	};
	assert.deepEqual(parseLibraryCommand(normal), normal);
});
