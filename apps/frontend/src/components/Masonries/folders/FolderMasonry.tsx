'use client';

import { CollectionCard } from '@/components/library/CollectionCard';
import { LibrarySkeleton } from '@/components/library/LibrarySkeleton';
import { Masonry } from '@/components/ui/Masonry';
import { useMaxColumns } from '@/hooks/useMaxColumns';
import { type FolderWithFilesCountAndCoverImage, folderMasonrySelectionAtom } from '@/store/foldersMasonry';
import { useSetAtom } from 'jotai';
import type { RenderComponentProps } from 'masonic';
import { useEffect } from 'react';

// Keep the render component stable so selection updates do not remount cards.
function FolderMasonryItem({ data }: RenderComponentProps<FolderWithFilesCountAndCoverImage>) {
	return <CollectionCard kind="folders" data={data} />;
}

type FoldersResponse = {
	count: number;
	results: FolderWithFilesCountAndCoverImage[];
};

export function FolderMasonry({ data }: { readonly data: FoldersResponse | undefined }) {
	const maxColumns = useMaxColumns();
	const setSelection = useSetAtom(folderMasonrySelectionAtom);

	useEffect(
		() => () => {
			setSelection([]);
		},
		[setSelection]
	);

	if (!data?.results.length) {
		return 'No folders found.';
	}

	return (
		<Masonry
			fallback={<LibrarySkeleton kind="folders" />}
			columnGutter={8}
			columnWidth={150}
			itemKey={item => item.uuid}
			items={data.results}
			key={data.results.length}
			maxColumnCount={maxColumns}
			render={FolderMasonryItem}
			role="list"
		/>
	);
}
