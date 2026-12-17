import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { UploadTask } from '@/store/uploads';
import { summarizeUploads } from './uploadSummary';

function task(id: string, status: UploadTask['status'], size = 100): UploadTask {
	return {
		id,
		status,
		size,
		batchId: 'batch',
		name: 'same.jpg',
		lastModified: 0,
		fingerprint: '',
		chunkSize: 100,
		destination: {},
		percent: 0,
		speed: 0
	};
}

test('progress weights bytes, survives clearing history and excludes earlier batches and cancelled transfers', () => {
	const done = task('1', 'completed', 1);
	const next = task('2', 'queued', 99);
	const history = { ...task('old', 'completed'), batchId: 'old' };
	const before = summarizeUploads([history, done, task('3', 'cancelled'), next], false, 0);
	assert.equal(before.percent, 1);
	assert.equal(before.title, 'Uploading 1 file');
	assert.equal(before.completed.length, 2);
	assert.equal(summarizeUploads([next], false, 0, { batchId: 'batch', size: 1 }).percent, 1);
	assert.equal(summarizeUploads([{ ...next, batchId: 'new' }], false, 0, { batchId: 'batch', size: 1 }).percent, 0);
});

test('transmitted bytes require acknowledgement and processing is protected from bulk operations', () => {
	const pending = { ...task('1', 'uploading'), transferredPercent: 100 };
	const result = summarizeUploads(
		[pending, task('2', 'assembling'), task('3', 'queued'), task('4', 'paused'), task('5', 'failed')],
		false,
		0
	);
	assert.deepEqual(
		result.active.map(item => item.id),
		['1', '2', '4']
	);
	assert.deepEqual(
		result.cancellable.map(item => item.id),
		['3', '4', '5']
	);
	assert.deepEqual(
		result.pausable.map(item => item.id),
		['3']
	);
	assert.equal(result.completed.length, 0);
	assert.equal(result.state, 'active');
	assert.equal(result.title, 'Uploading 4 files');
	assert.deepEqual(
		result.failed.map(item => item.id),
		['5']
	);
	assert.equal(summarizeUploads([task('0', 'uploading', 0)], false, 0).percent, 0);
	assert.equal(summarizeUploads([task('0', 'completed', 0)], false, 0).percent, 100);
	assert.equal(summarizeUploads([task('unknown', 'queued', Number.NaN)], false, 0).percent, 0);
});

test('guest pauses need a token and stale measurements never yield an ETA', () => {
	const active = { ...task('1', 'uploading'), speed: 10, progressAt: 1000 };
	const live = summarizeUploads([active], true, 1000);
	assert.match(live.subtitle, /10s left/);
	assert.equal(live.pausable.length, 0);
	assert.equal(summarizeUploads([{ ...active, sessionToken: 'token' }], true, 1000).pausable.length, 1);
	assert.doesNotMatch(summarizeUploads([active], false, 6000).subtitle, /left|\/s/);
	for (const status of ['paused', 'assembling', 'uploading'] as const)
		assert.doesNotMatch(summarizeUploads([active, task('2', status)], false, 1000).subtitle, /left/);
});

test('mixed outcomes replace progress with counts, then restore progress on retry', () => {
	const done = Array.from({ length: 5 }, (_, index) => task(String(index), 'completed', 20));
	const failed = task('video', 'failed', 320);
	const finished = summarizeUploads([...done, failed], false, 0);
	assert.equal(finished.title, 'Uploads finished');
	assert.equal(finished.subtitle, '5 completed · 1 failed');
	assert.equal(finished.showProgress, false);
	assert.equal(finished.total, 100);
	const retry = summarizeUploads([...done, { ...failed, status: 'queued' }], false, 0);
	assert.equal(retry.showProgress, true);
	assert.equal(retry.title, 'Uploading 1 file');
	assert.equal(retry.total, 420);
	assert.equal(retry.failed.length, 0);
	assert.equal(summarizeUploads([failed], false, 0).showProgress, false);
	assert.equal(summarizeUploads([task('1', 'awaiting-file')], false, 0).failed.length, 0);
});
