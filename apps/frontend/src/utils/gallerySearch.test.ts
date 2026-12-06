import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashKey } from '@tanstack/react-query';
import { galleryFileSearch, galleryFilterSearch, parseGallerySearch } from './gallerySearch';
import { LIBRARY_PAGE_SIZE, parseLibraryPage } from './libraryPagination';
import { filesQueryOptions } from './navigationQueries';

test('untrusted page parameters cannot produce negative, fractional, or unsafe offsets', () => {
	for (const value of [
		undefined,
		null,
		'',
		'oops',
		'2oops',
		'1e3',
		[],
		{},
		true,
		0,
		-1,
		1.5,
		Number.POSITIVE_INFINITY,
		'9007199254740991'
	]) {
		assert.equal(parseLibraryPage(value), undefined, String(value));
	}
	assert.equal(parseLibraryPage(1), undefined);
	assert.equal(parseLibraryPage('3'), 3);
	const maximum = Math.floor(Number.MAX_SAFE_INTEGER / LIBRARY_PAGE_SIZE);
	assert.equal(parseLibraryPage(maximum), maximum);
	assert.equal(parseLibraryPage(maximum + 1), undefined);
	assert.ok(Number.isSafeInteger((maximum - 1) * LIBRARY_PAGE_SIZE));
});

test('a bookmarked filtered page restores the same query identity and request as client pagination', () => {
	const search = parseGallerySearch({
		page: '3',
		search: ' sketch ',
		sort: 'name',
		view: 'list',
		tags: 'tag-a,tag-b',
		withoutFolders: true,
		type: 'image',
		dateFrom: '2026-01-01',
		dateTo: '2026-10-26',
		creator: 'artist',
		creatorMatch: 'exact',
		domain: 'example.com'
	});
	const body = galleryFileSearch(search);
	const bookmarked = filesQueryOptions('viewer', body, (search.page ?? 1) - 1);
	const navigated = filesQueryOptions(
		'viewer',
		{
			scope: { kind: 'personal' },
			query: 'sketch',
			sort: 'name-asc',
			tagUuids: ['tag-a', 'tag-b'],
			withoutFolders: true,
			type: 'image',
			dateFrom: '2026-01-01',
			dateTo: '2026-10-26',
			sourceCreator: { kind: 'exact', value: 'artist' },
			sourceDomain: 'example.com'
		},
		2
	);
	assert.equal(hashKey(bookmarked.queryKey), hashKey(navigated.queryKey));
	assert.deepEqual(bookmarked.queryKey.at(-1), { limit: 50, offset: 100 });
	assert.equal(galleryFileSearch(search, 'folder-1').withoutFolders, undefined);
});

test('invalid filters fall back safely and clearing filters removes every serialized filter', () => {
	const search = parseGallerySearch({
		page: -2,
		sort: 'arbitrary',
		type: 'invalid',
		search: ' '.repeat(300),
		dateFrom: '2026-02-30',
		dateTo: '2026-13-01',
		view: 'invalid',
		domain: 'https://example.com/path'
	});
	assert.deepEqual(galleryFileSearch(search), galleryFileSearch(parseGallerySearch({})));
	const filtered = parseGallerySearch({
		creator: 'artist',
		type: 'image',
		dateFrom: '2026-01-01',
		withoutFolders: true
	});
	assert.deepEqual(
		galleryFileSearch({ ...filtered, ...galleryFilterSearch({}) }),
		galleryFileSearch(parseGallerySearch({}))
	);
});
