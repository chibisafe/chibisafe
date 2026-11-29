import type { PublicFolder } from '@/utils/sharingMetadata';

export const publicFolder: PublicFolder = {
	uuid: 'folder',
	name: 'Shared photos',
	description: 'A photo collection',
	isNSFW: false,
	createdAt: '2026-10-02T00:00:00Z',
	updatedAt: '2026-10-02T00:00:00Z',
	canDownloadZip: false,
	filesCount: 1,
	coverImage: {
		uuid: 'file',
		identifier: 'cover',
		filename: 'cover.png',
		createdAt: '2026-10-02T00:00:00Z',
		thumbnailVersion: 'version',
		fileMetadata: {
			uuid: 'metadata',
			originalFilename: '',
			mimeType: 'image/png',
			size: 1000,
			originalWidth: 1600,
			originalHeight: 900,
			thumbnailWidth: 800,
			thumbnailHeight: 450,
			processingStatus: 'completed',
			hash: null,
			ip: null
		}
	}
};
