import type { UploadDestination } from '@/utils/upload';
import { atom } from 'jotai';
export type UploadTask = {
	id: string;
	batchId?: string;
	progressAt?: number;
	name: string;
	size: number;
	lastModified: number;
	fingerprint: string;
	file?: File;
	thumbnail?: Blob;
	mimeType?: string;
	destination: UploadDestination;
	chunkSize: number;
	sessionUuid?: string;
	sessionToken?: string;
	storedFilename?: string;
	fileUuid?: string;
	totalChunks?: number;
	expiresAt?: string;
	status:
		| 'queued'
		| 'uploading'
		| 'assembling'
		| 'retrying'
		| 'paused'
		| 'awaiting-file'
		| 'completed'
		| 'failed'
		| 'cancelled'
		| 'cancelling';
	percent: number;
	transferredPercent?: number;
	speed: number;
	error?: string;
};
export const uploadsQueueAtom = atom<UploadTask[]>([]);
