import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from 'jotai';
import {
	createFileMasonryItemSelectionAtom,
	fileMasonryMobileSelectionActiveAtom,
	fileMasonrySelectionActiveAtom,
	fileMasonrySelectionAtom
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
