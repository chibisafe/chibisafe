import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import { createUploadRefresh } from './uploadRefresh';

test('completion bursts share a fixed window and later processing still refreshes', t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const client = new QueryClient();
	const invalidate = t.mock.method(client, 'invalidateQueries');
	const refresh = createUploadRefresh(client);
	refresh.schedule();
	t.mock.timers.tick(200);
	refresh.schedule();
	refresh.schedule();
	t.mock.timers.tick(50);
	assert.equal(invalidate.mock.callCount(), 1);
	assert.deepEqual(invalidate.mock.calls[0].arguments, [{ queryKey: ['library'] }]);
	refresh.schedule();
	t.mock.timers.tick(250);
	assert.equal(invalidate.mock.callCount(), 2);
});

test('owner cleanup marks the library stale without starting a request for the next viewer', t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const client = new QueryClient();
	const invalidate = t.mock.method(client, 'invalidateQueries');
	const refresh = createUploadRefresh(client);
	refresh.schedule();
	refresh.cancel();
	refresh.cancel();
	t.mock.timers.tick(300);
	assert.equal(invalidate.mock.callCount(), 1);
	assert.deepEqual(invalidate.mock.calls[0].arguments, [{ queryKey: ['library'], refetchType: 'none' }]);
	refresh.schedule();
	t.mock.timers.tick(250);
	assert.equal(invalidate.mock.callCount(), 2);
});
