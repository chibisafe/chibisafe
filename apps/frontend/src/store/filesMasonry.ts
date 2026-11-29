import type { paths } from '@/utils/openapiSchema';
import { atom } from 'jotai';
import { atomWithImmer } from 'jotai-immer';

type FileListItem = paths['/api/v1/files']['get']['responses'][200]['content']['application/json']['results'][number];
export type FileWithFileMetadata = Pick<
	FileListItem,
	'uuid' | 'identifier' | 'filename' | 'createdAt' | 'fileMetadata' | 'quarantineFile' | 'user' | 'isNSFW'
> & { isOwner?: boolean; thumbnailVersion?: string | null };

export const fileMasonryModalItemsAtom = atom<FileWithFileMetadata[] | null>(null);

export const fileMasonryModalItemAtom = atom<{
	readonly data: FileWithFileMetadata;
	readonly index: number;
} | null>(null);

export const fileMasonryModalItemIndexAtom = atom(0);

export const fileMasonrySelectionAtom = atomWithImmer<FileWithFileMetadata['uuid'][]>([]);

const fileMasonrySelectionSetAtom = atom(get => new Set(get(fileMasonrySelectionAtom)));

// Create once per mounted card so unrelated selection changes do not rerender it.
export const createFileMasonryItemSelectionAtom = (uuid: FileWithFileMetadata['uuid']) =>
	atom(get => get(fileMasonrySelectionSetAtom).has(uuid));

export const fileMasonryMobileSelectionActiveAtom = atom(false);

export const fileMasonrySelectionActiveAtom = atom(
	get => get(fileMasonrySelectionAtom).length > 0 || get(fileMasonryMobileSelectionActiveAtom)
);
