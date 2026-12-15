import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from 'jotai';
import {
	closeFilePreviewAtom,
	createFileMasonryItemSelectionAtom,
	fileMasonryMobileSelectionActiveAtom,
	fileMasonryModalItemAtom,
	fileMasonryScrollRequestAtom,
	fileMasonrySelectionActiveAtom,
	fileMasonrySelectionAtom,
	updateFilePreviewItemsAtom
} from './filesMasonry';

test('file selection only notifies affected cards, including select all and reset', () => {
	const store = createStore();
	const first = createFileMasonryItemSelectionAtom('first');
	const second = createFileMasonryItemSelectionAtom('second');
	const updates: string[] = [];
	const unsubscribeFirst = store.sub(first, () => updates.push(`first:${store.get(first)}`));
	const unsubscribeSecond = store.sub(second, () => updates.push(`second:${store.get(second)}`));
	try {
		store.set(fileMasonrySelectionAtom, draft => {
			draft.push('first');
		});
		assert.deepEqual(updates, ['first:true']);
		updates.length = 0;

		store.set(fileMasonrySelectionAtom, ['first', 'second']);
		assert.deepEqual(updates, ['second:true']);
		updates.length = 0;

		store.set(fileMasonrySelectionAtom, ['second']);
		assert.deepEqual(updates, ['first:false']);
		updates.length = 0;

		store.set(fileMasonrySelectionAtom, []);
		assert.deepEqual(updates, ['second:false']);
		updates.length = 0;

		store.set(fileMasonrySelectionAtom, []);
		assert.deepEqual(updates, []);
	} finally {
		unsubscribeFirst();
		unsubscribeSecond();
	}
});

test('selection mode only notifies cards when entering or leaving, including mobile mode', () => {
	const store = createStore();
	const updates: boolean[] = [];
	const unsubscribe = store.sub(fileMasonrySelectionActiveAtom, () =>
		updates.push(store.get(fileMasonrySelectionActiveAtom))
	);
	try {
		store.set(fileMasonrySelectionAtom, ['first']);
		store.set(fileMasonrySelectionAtom, ['first', 'second']);
		store.set(fileMasonrySelectionAtom, ['second']);
		assert.deepEqual(updates, [true]);

		store.set(fileMasonryMobileSelectionActiveAtom, true);
		store.set(fileMasonrySelectionAtom, []);
		assert.deepEqual(updates, [true]);

		store.set(fileMasonryMobileSelectionActiveAtom, false);
		assert.deepEqual(updates, [true, false]);
	} finally {
		unsubscribe();
	}
});

const firstFile = {
	uuid: 'first',
	identifier: 'one',
	filename: 'one.png',
	createdAt: '2026-09-20T00:00:00Z',
	fileMetadata: null,
	quarantineFile: null
};
const secondFile = { ...firstFile, uuid: 'second', identifier: 'two', filename: 'two.png' };

test('preview follows the current result by UUID and removal cannot reopen it', () => {
	const store = createStore();
	store.set(updateFilePreviewItemsAtom, [firstFile, secondFile]);
	store.set(fileMasonryModalItemAtom, secondFile.uuid);
	const updated = { ...secondFile, thumbnailVersion: 'changed' };
	store.set(updateFilePreviewItemsAtom, [updated, firstFile]);
	assert.equal(store.get(fileMasonryModalItemAtom)?.data, updated);
	assert.equal(store.get(fileMasonryModalItemAtom)?.index, 0);
	store.set(updateFilePreviewItemsAtom, [firstFile]);
	store.set(updateFilePreviewItemsAtom, [firstFile, secondFile]);
	assert.equal(store.get(fileMasonryModalItemAtom), null);
	assert.equal(store.get(fileMasonryScrollRequestAtom), null);
});

test('only an explicit close requests restoration, including the first file', () => {
	const store = createStore();
	store.set(updateFilePreviewItemsAtom, [firstFile, secondFile]);
	store.set(fileMasonryModalItemAtom, firstFile.uuid);
	store.set(closeFilePreviewAtom);
	assert.equal(store.get(fileMasonryModalItemAtom), null);
	assert.equal(store.get(fileMasonryScrollRequestAtom), firstFile.uuid);
	store.set(updateFilePreviewItemsAtom, null);
	assert.equal(store.get(fileMasonryScrollRequestAtom), null);
});

test('losing quarantine access closes the preview without scrolling or reopening', () => {
	const store = createStore();
	const files = [{ ...firstFile, quarantineFile: { ...firstFile, reason: 'Review' } }];
	store.set(updateFilePreviewItemsAtom, files, true);
	store.set(fileMasonryModalItemAtom, firstFile.uuid);
	assert.equal(store.get(fileMasonryModalItemAtom)?.data, files[0]);
	store.set(updateFilePreviewItemsAtom, files, false);
	store.set(updateFilePreviewItemsAtom, files, true);
	assert.equal(store.get(fileMasonryModalItemAtom), null);
	assert.equal(store.get(fileMasonryScrollRequestAtom), null);
});
