import type { paths } from '@/utils/openapiSchema';
import { atom } from 'jotai';
import { atomWithImmer } from 'jotai-immer';

export type FolderWithFilesCountAndCoverImage =
	paths['/api/v1/folders']['get']['responses'][200]['content']['application/json']['results'][number];

export const folderMasonryModalItemsAtom = atom<FolderWithFilesCountAndCoverImage[] | null>(null);

export const folderMasonryModalItemAtom = atom<{
	readonly data: FolderWithFilesCountAndCoverImage;
	readonly index: number;
} | null>(null);

export const folderMasonryModalItemIndexAtom = atom<number | null>(null);

export const folderMasonrySelectionAtom = atomWithImmer<FolderWithFilesCountAndCoverImage['uuid'][]>([]);

export const folderMasonryMobileSelectionActiveAtom = atom(false);

export const folderMasonrySelectionActiveAtom = atom(
	get => get(folderMasonrySelectionAtom).length > 0 || get(folderMasonryMobileSelectionActiveAtom)
);
