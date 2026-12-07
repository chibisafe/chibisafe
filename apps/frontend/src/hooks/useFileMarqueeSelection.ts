import { fileMasonrySelectionAtom } from '@/store/filesMasonry';
import { type Atom, atom, useAtomValue, useSetAtom } from 'jotai';
import { useMemo, useState } from 'react';

export function useFileMarqueeSelection(selectable: ReadonlySet<string>) {
	const [preview] = useState(() => atom<ReadonlySet<string>>(new Set<string>()));
	const setPreview = useSetAtom(preview);
	const setSelection = useSetAtom(fileMasonrySelectionAtom);

	return {
		preview,
		onPreview: (keys: readonly string[]) => {
			const eligible = keys.filter(key => selectable.has(key));
			setPreview(previous =>
				previous.size === eligible.length && eligible.every(key => previous.has(key))
					? previous
					: new Set(eligible)
			);
		},
		onCommit: (keys: readonly string[]) =>
			setSelection(previous => {
				const added = keys.filter(key => selectable.has(key) && !previous.includes(key));
				return added.length ? [...previous, ...added] : previous;
			}),
		onClear: () => setSelection(previous => (previous.length ? [] : previous)),
		onSelectAll: () => setSelection([...selectable])
	};
}

export function useFileSelectionPreview(preview: Atom<ReadonlySet<string>>, key: string) {
	const previewed = useMemo(() => atom(get => get(preview).has(key)), [preview, key]);
	return useAtomValue(previewed);
}
