import type { paths } from '@/utils/openapiSchema';
import { atomWithImmer } from 'jotai-immer';

export type TagWithFilesCountAndCoverImage =
	paths['/api/v1/tags']['get']['responses'][200]['content']['application/json']['results'][number];

export const tagMasonrySelectionAtom = atomWithImmer<TagWithFilesCountAndCoverImage['uuid'][]>([]);
