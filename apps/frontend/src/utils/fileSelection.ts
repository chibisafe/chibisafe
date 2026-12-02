import type { FileWithFileMetadata } from '@/store/filesMasonry';

export function canSelectFile(file: Pick<FileWithFileMetadata, 'isOwner'>, canManageFiles = false) {
	return file.isOwner === true || canManageFiles;
}

export function getSelectableFileIds(files: readonly FileWithFileMetadata[], canManageFiles: boolean) {
	return files.filter(file => canSelectFile(file, canManageFiles)).map(file => file.uuid);
}
