import type { fileMasonrySelectionAtom } from '@/store/filesMasonry';
import { type GallerySearch, parseGallerySearch } from '@/utils/gallerySearch';
import { useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { useAtom } from 'jotai';
import { useCallback, useEffect, useRef, useState } from 'react';

export function useGallerySearch() {
	const search = parseGallerySearch(useSearch({ strict: false }));
	const navigate = useNavigate();
	const updateSearch = useCallback(
		(patch: Partial<GallerySearch> & { ip?: string; userUuid?: string }, replace = false, resetScroll = false) =>
			void navigate({
				to: '.',
				search: previous => ({
					...previous,
					page: undefined,
					...patch
				}),
				replace,
				resetScroll
			}),
		[navigate]
	);
	const setPage = useCallback(
		(page: number, { replace = false }: { replace?: boolean } = {}) =>
			// Explicit pagination pushes a new history entry and resets the document scroll.
			updateSearch({ page: page > 0 ? page + 1 : undefined }, replace, !replace),
		[updateSearch]
	);
	return { search, page: (search.page ?? 1) - 1, updateSearch, setPage };
}

// Keep typing responsive while committing one URL/query update after a pause.
// External navigation cancels pending input so Back cannot be overwritten by a timer.
export function useGallerySearchInput(value: string | undefined, onChange: (value: string) => void) {
	const router = useRouter();
	const searchKey = JSON.stringify(useSearch({ strict: false }));
	const [input, setInput] = useState(value ?? '');
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const previousSearchKey = useRef<string | undefined>(undefined);
	const onChangeRef = useRef(onChange);
	onChangeRef.current = onChange;
	useEffect(() => {
		if (previousSearchKey.current !== searchKey) {
			previousSearchKey.current = searchKey;
			setInput(value ?? '');
		}
		clearTimeout(timer.current);
		return () => clearTimeout(timer.current);
	}, [value, searchKey]);
	return {
		input,
		isSearchPending: input.trim() !== (value ?? ''),
		onInputChange: (next: string) => {
			setInput(next);
			clearTimeout(timer.current);
			const href = router.state.location.href;
			timer.current = setTimeout(() => {
				if (router.state.location.href === href) onChangeRef.current(next.trim());
			}, 300);
		}
	};
}

export function useGallerySelection(atom: typeof fileMasonrySelectionAtom, position: string) {
	const selection = useAtom(atom);
	const [, setSelection] = selection;
	const previousPosition = useRef<string | undefined>(undefined);
	useEffect(() => {
		if (previousPosition.current === position) return;
		previousPosition.current = position;
		setSelection([]);
	}, [position, setSelection]);
	return selection;
}
