import type { paths } from '@/utils/openapiSchema';
import { atomWithImmer } from 'jotai-immer';

export type FolderWithFilesCountAndCoverImage =
	paths['/api/v1/folders']['get']['responses'][200]['content']['application/json']['results'][number];

export const folderMasonrySelectionAtom = atomWithImmer<FolderWithFilesCountAndCoverImage['uuid'][]>([]);
