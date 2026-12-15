import { type FileWithFileMetadata, updateFilePreviewItemsAtom } from '@/store/filesMasonry';
import { useSetAtom } from 'jotai';
import { useEffect } from 'react';

export function useFilePreviewItems(items: FileWithFileMetadata[] | undefined, allowQuarantine = false) {
	const update = useSetAtom(updateFilePreviewItemsAtom);
	useEffect(() => {
		update(items ?? null, allowQuarantine);
	}, [items, allowQuarantine, update]);
	useEffect(() => () => update(null), [update]);
}
