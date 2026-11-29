import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCompletedUpload, parseDirectUpload } from './uploadResult';

test('completion correlation uses session UUID and server filename, never the original upload name', () => {
	assert.deepEqual(parseCompletedUpload({ sessionUuid: 'session', fileUuid: 'file', filename: 'stored.png' }), {
		sessionUuid: 'session',
		fileUuid: 'file',
		filename: 'stored.png'
	});
	assert.equal(parseCompletedUpload({ filename: 'original.png' }), undefined);
	assert.equal(parseCompletedUpload(null), undefined);
	assert.deepEqual(parseDirectUpload({ uuid: 'file', filename: 'stored.txt' }), {
		fileUuid: 'file',
		storedFilename: 'stored.txt'
	});
});
