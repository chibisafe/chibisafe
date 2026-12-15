import type { createUploadQueue } from '@/utils/uploadQueue';
import type { createUploadRefresh } from '@/utils/uploadRefresh';
import { createContext } from 'react';

export type QueueRuntime = {
	owner?: string;
	refresh: ReturnType<typeof createUploadRefresh>;
	queue: ReturnType<typeof createUploadQueue>;
};

// Keep context identity independent of hot reloads of the provider and its consumers.
export const UploadQueueContext = createContext<{
	runtime: QueueRuntime;
	owner?: string;
	isReady: boolean;
} | null>(null);
