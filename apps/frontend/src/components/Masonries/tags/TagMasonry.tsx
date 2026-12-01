'use client';

import { CollectionCard } from '@/components/library/CollectionCard';
import { LibrarySkeleton } from '@/components/library/LibrarySkeleton';
import { Masonry } from '@/components/ui/Masonry';
import { useMaxColumns } from '@/hooks/useMaxColumns';
import {
	type TagWithFilesCountAndCoverImage,
	tagMasonryMobileSelectionActiveAtom,
	tagMasonrySelectionAtom
} from '@/store/tagsMasonry';
import { useSetAtom } from 'jotai';
import type { RenderComponentProps } from 'masonic';
import { useEffect } from 'react';

// Keep the render component stable so selection updates do not remount cards.
function TagMasonryItem({ data }: RenderComponentProps<TagWithFilesCountAndCoverImage>) {
	return <CollectionCard kind="tags" data={data} />;
}

type TagsResponse = {
	count: number;
	results: TagWithFilesCountAndCoverImage[];
};

export function TagMasonry({ data }: { readonly data: TagsResponse | undefined }) {
	const maxColumns = useMaxColumns();
	const setSelection = useSetAtom(tagMasonrySelectionAtom);
	const setIsMobileSelectionActive = useSetAtom(tagMasonryMobileSelectionActiveAtom);

	useEffect(
		() => () => {
			setSelection([]);
			setIsMobileSelectionActive(false);
		},
		[setIsMobileSelectionActive, setSelection]
	);

	if (!data?.results.length) {
		return 'No tags found.';
	}

	return (
		<Masonry
			fallback={<LibrarySkeleton kind="tags" />}
			columnGutter={8}
			columnWidth={150}
			itemKey={item => item.uuid}
			items={data.results}
			key={data.results.length}
			maxColumnCount={maxColumns}
			render={TagMasonryItem}
			role="list"
		/>
	);
}
