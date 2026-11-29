import { CollectionDropzone } from '@/components/library/CollectionDropzone';
import type { TagWithFilesCountAndCoverImage } from '@/store/tagsMasonry';
import type { DropZoneProps } from 'react-aria-components';
export function TagMasonryDropzone({
	item,
	children,
	...props
}: DropZoneProps & { readonly item: { data: TagWithFilesCountAndCoverImage } }) {
	return (
		<CollectionDropzone {...props} name={item.data.name} destination={{ tagUuid: item.data.uuid }}>
			{children}
		</CollectionDropzone>
	);
}
