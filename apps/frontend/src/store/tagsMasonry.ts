import type { paths } from '@/utils/openapiSchema';
import { atom } from 'jotai';
import { atomWithImmer } from 'jotai-immer';

export type TagWithFilesCountAndCoverImage =
	paths['/api/v1/tags']['get']['responses'][200]['content']['application/json']['results'][number];

export const tagMasonryModalItemsAtom = atom<TagWithFilesCountAndCoverImage[] | null>(null);

export const tagMasonryModalItemAtom = atom<{
	readonly data: TagWithFilesCountAndCoverImage;
	readonly index: number;
} | null>(null);

export const tagMasonryModalItemIndexAtom = atom<number | null>(null);

export const tagMasonrySelectionAtom = atomWithImmer<TagWithFilesCountAndCoverImage['uuid'][]>([]);

export const tagMasonryMobileSelectionActiveAtom = atom(false);

export const tagMasonrySelectionActiveAtom = atom(
	get => get(tagMasonrySelectionAtom).length > 0 || get(tagMasonryMobileSelectionActiveAtom)
);
