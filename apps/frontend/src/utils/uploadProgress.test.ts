import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type UploadProgress, createUploadProgress } from './uploadProgress';

test('live progress and speed advance within a chunk without acknowledging it', () => {
	let time = 0;
	const values: UploadProgress[] = [];
	const report = createUploadProgress(
		150,
		value => values.push(value),
		() => time
	);
	report(0);
	time = 1000;
	report(0, 30);
	assert.equal(values.at(-1)?.transferredPercent, 20);
	assert.equal(values.at(-1)?.percent, 0);
	assert.equal(values.at(-1)?.speed, 30);
	time = 2000;
	report(0, 60);
	assert.equal(values.at(-1)?.transferredPercent, 40);
	assert.equal(values.at(-1)?.speed, 30);
	report(90);
	assert.equal(values.at(-1)?.percent, 60);
	time = 3000;
	report(90, 120);
	assert.equal(values.at(-1)?.transferredPercent, 80);
	assert.equal(values.at(-1)?.percent, 60);
	time = 4000;
	report(90, 150);
	assert.equal(values.at(-1)?.transferredPercent, 100);
	assert.equal(values.at(-1)?.percent, 60);
	assert.equal(values.at(-1)?.speed, 0);
	report(150);
	assert.equal(values.at(-1)?.percent, 100);
});

test('resumed bytes do not inflate speed and live events are throttled without dropping acknowledgements', () => {
	let time = 0;
	const values: UploadProgress[] = [];
	const report = createUploadProgress(
		1000,
		value => values.push(value),
		() => time
	);
	report(500);
	assert.equal(values[0].speed, 0);
	time = 50;
	report(500, 510);
	assert.equal(values.length, 1);
	time = 1000;
	report(500, 600);
	assert.equal(values.at(-1)?.speed, 100);
	time = 1050;
	report(600);
	assert.equal(values.at(-1)?.percent, 60);
});
