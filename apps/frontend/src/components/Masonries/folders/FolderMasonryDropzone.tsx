import { CollectionDropzone } from '@/components/library/CollectionDropzone';
import type { FolderWithFilesCountAndCoverImage } from '@/store/foldersMasonry';
import type { DropZoneProps } from 'react-aria-components';
export function FolderMasonryDropzone({
	item,
	children,
	...props
}: DropZoneProps & { readonly item: { data: FolderWithFilesCountAndCoverImage } }) {
	return (
		<CollectionDropzone {...props} name={item.data.name} destination={{ folderUuid: item.data.uuid }}>
			{children}
		</CollectionDropzone>
	);
}
