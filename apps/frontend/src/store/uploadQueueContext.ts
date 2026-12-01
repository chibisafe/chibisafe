import type { createUploadQueue } from '@/utils/uploadQueue';
import { createContext } from 'react';

export type QueueRuntime = { owner?: string; queue: ReturnType<typeof createUploadQueue> };

// Keep context identity independent of hot reloads of the provider and its consumers.
export const UploadQueueContext = createContext<{
	runtime: QueueRuntime;
	owner?: string;
	isReady: boolean;
} | null>(null);
