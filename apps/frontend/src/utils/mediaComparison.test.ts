import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comparisonLink, comparisonMedia } from './mediaComparison';

const files = [
	{ uuid: 'private-a', filename: 'Public_1.webp', quarantineFile: null },
	{ uuid: 'private-b', filename: 'Public-2.MP4', quarantineFile: null },
	{ uuid: 'private-c', filename: 'document.pdf', quarantineFile: null }
];

test('comparison links keep selection order and only expose public filenames', () => {
	assert.equal(comparisonLink(['private-b', 'private-a'], files), '/compare?first=Public-2.MP4&second=Public_1.webp');
	assert.equal(comparisonMedia('Public-2.MP4')?.video, true);
	assert.equal(comparisonMedia('Public_1.webp')?.video, false);
});

test('only two distinct, available visual files can be compared', () => {
	for (const selection of [
		[],
		['private-a'],
		['private-a', 'private-a'],
		['unknown', 'private-b'],
		['private-a', 'private-c'],
		files.map(file => file.uuid)
	])
		assert.equal(comparisonLink(selection, files), undefined);
	const quarantineFile = {
		uuid: 'blocked',
		identifier: 'blocked',
		filename: 'blocked.png',
		reason: null,
		createdAt: '2026-12-28'
	};
	assert.equal(
		comparisonLink(
			['private-a', 'private-b'],
			files.map(file => ({ ...file, quarantineFile }))
		),
		undefined
	);
});

test('comparison parameters cannot point outside the public file route', () => {
	for (const value of [
		undefined,
		{},
		['a.jpg'],
		'https://example.org/a.png',
		'../a.png',
		'thumbnails/a.webp',
		'a.mp4?x',
		'a.png#x',
		'a.html',
		'a%2Fz.jpg'
	])
		assert.equal(comparisonMedia(value), undefined);
});
