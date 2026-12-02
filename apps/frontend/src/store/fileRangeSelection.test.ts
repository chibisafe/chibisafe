import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileMasonrySelectionAtom } from '@/store/filesMasonry';
import { createStore } from 'jotai';
import { createFileRangeSelection } from './fileRangeSelection';

test('expands and contracts a range around its anchor while retaining prior picks', () => {
	const store = createStore();
	const { selectAtom, anchorAtom } = createFileRangeSelection(['newest', 'second', 'third', 'fourth', 'oldest']);
	store.set(selectAtom, 'oldest');
	store.set(selectAtom, 'fourth');
	store.set(selectAtom, 'newest', true);
	assert.deepEqual(
		new Set(store.get(fileMasonrySelectionAtom)),
		new Set(['newest', 'second', 'third', 'fourth', 'oldest'])
	);
	assert.equal(store.get(anchorAtom), 'fourth');

	store.set(selectAtom, 'third', true);
	assert.deepEqual(new Set(store.get(fileMasonrySelectionAtom)), new Set(['third', 'fourth', 'oldest']));
});

test('respects the eligible keys and discards the range after the selection resets', () => {
	const store = createStore();
	const { selectAtom, anchorAtom } = createFileRangeSelection(['newest', 'oldest']);
	store.set(selectAtom, 'newest');
	store.set(selectAtom, 'unavailable', true);
	assert.deepEqual(store.get(fileMasonrySelectionAtom), ['newest']);

	store.set(selectAtom, 'oldest', true);
	assert.deepEqual(store.get(fileMasonrySelectionAtom), ['newest', 'oldest']);
	store.set(fileMasonrySelectionAtom, []);
	assert.equal(store.get(anchorAtom), undefined);
	store.set(selectAtom, 'oldest', true);
	assert.deepEqual(store.get(fileMasonrySelectionAtom), ['oldest']);
});
