import type { FileWithFileMetadata } from '@/store/filesMasonry';

export const fileSortOptions = [
	{ id: 'newest', label: 'Newest first' },
	{ id: 'oldest', label: 'Oldest first' },
	{ id: 'name', label: 'Name A–Z' },
	{ id: 'name-desc', label: 'Name Z–A' },
	{ id: 'largest', label: 'Largest first' },
	{ id: 'smallest', label: 'Smallest first' }
] as const;

export type FileSort = (typeof fileSortOptions)[number]['id'];
export type FileView = 'masonry' | 'list';

export function canDownloadFile(file: FileWithFileMetadata, canManageFiles = false) {
	return !file.quarantineFile && Boolean(file.publicPreview || file.isOwner || canManageFiles);
}

export function fileDownloadUrl(file: FileWithFileMetadata) {
	return file.publicPreview
		? `/api/media/${encodeURIComponent(file.filename)}`
		: `/api/v1/files/${file.uuid}/download`;
}

export function getFileDisplayName(file: FileWithFileMetadata) {
	return file.fileMetadata?.originalFilename || file.filename;
}

export function sortFiles(files: readonly FileWithFileMetadata[], sort: FileSort) {
	return [...files].sort((a, b) => {
		switch (sort) {
			case 'oldest':
				return Date.parse(a.createdAt) - Date.parse(b.createdAt);
			case 'name':
				return getFileDisplayName(a).localeCompare(getFileDisplayName(b), undefined, {
					numeric: true,
					sensitivity: 'base'
				});
			case 'name-desc':
				return getFileDisplayName(b).localeCompare(getFileDisplayName(a), undefined, {
					numeric: true,
					sensitivity: 'base'
				});
			case 'smallest':
				return (a.fileMetadata?.size ?? 0) - (b.fileMetadata?.size ?? 0);
			case 'largest':
				return (b.fileMetadata?.size ?? 0) - (a.fileMetadata?.size ?? 0);
			default:
				return Date.parse(b.createdAt) - Date.parse(a.createdAt);
		}
	});
}
