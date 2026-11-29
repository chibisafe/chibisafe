import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse, safeParse } from 'valibot';
import {
	fileSourceRefreshPredicate,
	fileSourceSchema,
	fileSourceValues,
	httpUrl,
	parseSourceSearch,
	sourceDomain,
	sourceFilterSearch,
	sourceSearchFilters,
	validSourceDomain
} from './fileSource';

test('source editing trims fields, clears blanks, and keeps date-only publication values', () => {
	assert.deepEqual(
		parse(fileSourceSchema, {
			...fileSourceValues(),
			source: '  https://x.com/artist/status/123  ',
			sourceCreator: ' artist ',
			sourceTitle: '  ',
			sourceNotes: '\n attribution \n',
			sourcePublishedDate: '2024-02-29'
		}),
		{
			...fileSourceValues(),
			source: 'https://x.com/artist/status/123',
			sourceCreator: 'artist',
			sourceNotes: 'attribution',
			sourcePublishedDate: '2024-02-29'
		}
	);
	for (const values of [
		{ source: 's'.repeat(2049) },
		{ sourceCreator: 'c'.repeat(201) },
		{ sourceTitle: 't'.repeat(501) },
		{ sourceNotes: 'n'.repeat(4001) },
		{ sourceCreatorUrl: 'javascript:alert(1)' },
		{ sourceCreatorUrl: '/profile' },
		{ sourcePublishedDate: '2025-02-29' },
		{ sourcePublishedDate: '2026-04-31' },
		{ sourcePublishedDate: '2026-10-19T00:00:00Z' }
	])
		assert.equal(safeParse(fileSourceSchema, { ...fileSourceValues(), ...values }).success, false);
	assert.equal(safeParse(fileSourceSchema, { ...fileSourceValues(), source: 'Book 3, page 24' }).success, true);
});

test('only HTTP(S) references become links and domain browsing normalizes hostnames', () => {
	assert.equal(httpUrl('https://x.com/post/1')?.hostname, 'x.com');
	assert.equal(sourceDomain('https://WWW.X.COM./artist/status/123?media=1'), 'x.com');
	assert.equal(sourceDomain('https://art.example.com/post/1'), 'art.example.com');
	assert.equal(sourceDomain('https://[::1]:3000/post'), '[::1]');
	for (const value of [
		'javascript:alert(1)',
		'data:text/html,test',
		'/local',
		'Book 3, page 24',
		'ftp://example.com'
	]) {
		assert.equal(httpUrl(value), null);
		assert.equal(sourceDomain(value), undefined);
	}
	for (const value of ['https://x.com', 'x.com/path', 'x.com:443', 'artist@x.com', 'bad%host'])
		assert.equal(validSourceDomain(value), false);
});

test('related-file filters round-trip through URLs without losing exact source or creator matching', () => {
	const filters = {
		source: { kind: 'exact' as const, value: 'https://x.com/artist/status/123?ref=one&media=2' },
		sourceCreator: { kind: 'exact' as const, value: 'Artist Name' },
		sourceDomain: 'x.com'
	};
	assert.deepEqual(sourceSearchFilters(parseSourceSearch(sourceFilterSearch(filters))), filters);
	const contains = sourceSearchFilters(parseSourceSearch({ source: ' post ', creator: ' Artist ' }));
	assert.deepEqual(contains.source, { kind: 'contains', value: 'post' });
	assert.deepEqual(contains.sourceCreator, { kind: 'contains', value: 'Artist' });
	assert.deepEqual(sourceSearchFilters(parseSourceSearch({ source: [], creator: {}, domain: 'https://x.com' })), {
		source: undefined,
		sourceCreator: undefined,
		sourceDomain: undefined
	});
});

test('source edits refresh details and every cached search without discarding unrelated content', () => {
	const matches = fileSourceRefreshPredicate('file-a');
	for (const key of [
		['library', 'file', 'file-a'],
		['library', 'files', 'owner', { source: { kind: 'exact', value: 'old source' } }],
		['library', 'admin-files'],
		['library', 'picker', 'files']
	])
		assert.equal(matches(key), true, JSON.stringify(key));
	for (const key of [
		['library', 'file', 'file-b'],
		['library', 'file-text', 'file-a'],
		['library', 'membership-choices', 'folders'],
		['library', 'folders'],
		['library', 'shares', 'folder-a'],
		['library', 'public-files'],
		['account', 'storage']
	])
		assert.equal(matches(key), false, JSON.stringify(key));
});
