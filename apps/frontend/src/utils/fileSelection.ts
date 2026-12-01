import type { FileWithFileMetadata } from '@/store/filesMasonry';

export function canSelectFile(file: Pick<FileWithFileMetadata, 'isOwner'>, canManageFiles = false) {
	return file.isOwner === true || canManageFiles;
}
