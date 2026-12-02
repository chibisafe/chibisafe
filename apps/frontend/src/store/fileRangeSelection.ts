import { fileMasonrySelectionAtom } from '@/store/filesMasonry';
import { atom } from 'jotai';

type Range = {
	readonly anchor: string;
	readonly base?: readonly string[];
	readonly selection: readonly string[];
};

export function createFileRangeSelection(orderedKeys: readonly string[]) {
	const positions = new Map(orderedKeys.map((key, index) => [key, index]));
	const rangeAtom = atom<Range | null>(null);

	const anchorAtom = atom(get => {
		const range = get(rangeAtom);
		return range?.base && range.selection === get(fileMasonrySelectionAtom) ? range.anchor : undefined;
	});

	const selectAtom = atom(null, (get, set, key: string, extend = false) => {
		const position = positions.get(key);
		if (position === undefined) return;

		const selection = get(fileMasonrySelectionAtom);
		if (!extend) {
			const selected = selection.includes(key);
			const next = selected ? selection.filter(id => id !== key) : [...selection, key];
			set(fileMasonrySelectionAtom, next);
			const anchor = selected ? next.at(-1) : key;
			set(rangeAtom, anchor ? { anchor, selection: get(fileMasonrySelectionAtom) } : null);
			return;
		}

		const previous = get(rangeAtom);
		const range = previous?.selection === selection ? previous : null;
		const anchor = range?.anchor ?? (selection.length === 1 && positions.has(selection[0]) ? selection[0] : key);
		const start = positions.get(anchor) ?? position;
		const base = range?.base ?? selection;
		const keys = orderedKeys.slice(Math.min(start, position), Math.max(start, position) + 1);
		set(fileMasonrySelectionAtom, [...new Set([...base, ...keys])]);
		set(rangeAtom, { anchor, base, selection: get(fileMasonrySelectionAtom) });
	});

	return { anchorAtom, selectAtom };
}

export type FileRangeSelection = ReturnType<typeof createFileRangeSelection>;
