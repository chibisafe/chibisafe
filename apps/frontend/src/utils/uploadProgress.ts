import type { UploadTask } from '@/store/uploads';
export const transferred = (task: UploadTask) => task.transferredPercent ?? task.percent;
export function displayStatus(task: UploadTask) {
	if (task.status === 'assembling' || (task.status === 'uploading' && transferred(task) >= 100)) return 'processing';
	return task.status;
}
const processing = (task: UploadTask) => displayStatus(task) === 'processing';
export const canPause = (task: UploadTask, guest: boolean) =>
	!processing(task) &&
	['uploading', 'queued', 'retrying'].includes(task.status) &&
	(!guest || Boolean(task.sessionToken));
export const canCancel = (task: UploadTask) =>
	!processing(task) && !['completed', 'cancelled', 'cancelling'].includes(task.status);
export const canResume = (task: UploadTask) => task.status === 'paused' && Boolean(task.file);
export type UploadProgress = { percent: number; transferredPercent: number; speed: number };

// XHR counts transmitted bytes; only a chunk acknowledgement advances durable progress.
export function createUploadProgress(
	size: number,
	notify: (progress: UploadProgress) => void,
	now = () => performance.now()
) {
	let lastTime = now();
	let lastSent: number | undefined;
	let lastAcknowledged = -1;
	let speed = 0;
	return (acknowledged: number, sent = acknowledged) => {
		const time = now();
		const elapsed = time - lastTime;
		const confirmed = acknowledged !== lastAcknowledged;
		if (!confirmed && elapsed < 100 && sent < size) return;
		if (lastSent !== undefined && elapsed > 0) {
			const sample = Math.max(0, sent - lastSent) / (elapsed / 1000);
			speed = speed ? speed * 0.65 + sample * 0.35 : sample;
		}
		lastTime = time;
		lastSent = sent;
		lastAcknowledged = acknowledged;
		notify({
			percent: size ? Math.min(100, (acknowledged / size) * 100) : 100,
			transferredPercent: size ? Math.min(100, (sent / size) * 100) : 100,
			speed: sent >= size ? 0 : speed
		});
	};
}
