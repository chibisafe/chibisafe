import type { paths } from '@/utils/openapiSchema';
import { atom } from 'jotai';
import { atomWithImmer } from 'jotai-immer';

type FileListItem = paths['/api/v1/files']['get']['responses'][200]['content']['application/json']['results'][number];
export type FileWithFileMetadata = Pick<
	FileListItem,
	'uuid' | 'identifier' | 'filename' | 'createdAt' | 'fileMetadata' | 'quarantineFile' | 'user' | 'isNSFW'
> & { publicPreview?: boolean; isOwner?: boolean; thumbnailVersion?: string | null };

export const fileMasonryModalItemsAtom = atom<FileWithFileMetadata[] | null>(null);

const previewUuidAtom = atom<string | null>(null);
export const fileMasonryScrollRequestAtom = atom<string | null>(null);

export const fileMasonryModalItemAtom = atom(
	get => {
		const uuid = get(previewUuidAtom);
		if (uuid === null) return null;
		const items = get(fileMasonryModalItemsAtom);
		const index = items?.findIndex(file => file.uuid === uuid) ?? -1;
		return items && index >= 0 ? { data: items[index], index } : null;
	},
	(_get, set, uuid: string | null) => set(previewUuidAtom, uuid)
);

export const updateFilePreviewItemsAtom = atom(
	null,
	(get, set, items: FileWithFileMetadata[] | null, allowQuarantine = false) => {
		set(fileMasonryModalItemsAtom, items);
		const current = get(fileMasonryModalItemAtom);
		if (!current || (current.data.quarantineFile && !allowQuarantine)) set(previewUuidAtom, null);
		if (!items) set(fileMasonryScrollRequestAtom, null);
	}
);

export const closeFilePreviewAtom = atom(null, (get, set) => {
	set(fileMasonryScrollRequestAtom, get(previewUuidAtom));
	set(previewUuidAtom, null);
});

export const fileMasonrySelectionAtom = atomWithImmer<FileWithFileMetadata['uuid'][]>([]);

const fileMasonrySelectionSetAtom = atom(get => new Set(get(fileMasonrySelectionAtom)));

// Create once per mounted card so unrelated selection changes do not rerender it.
export const createFileMasonryItemSelectionAtom = (uuid: FileWithFileMetadata['uuid']) =>
	atom(get => get(fileMasonrySelectionSetAtom).has(uuid));

export const fileMasonryMobileSelectionActiveAtom = atom(false);

export const fileMasonrySelectionActiveAtom = atom(
	get => get(fileMasonrySelectionAtom).length > 0 || get(fileMasonryMobileSelectionActiveAtom)
);
