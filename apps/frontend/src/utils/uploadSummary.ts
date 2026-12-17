import type { UploadTask } from '@/store/uploads';
import { formatBytes } from '@/utils/file';
import { canCancel, canPause, canResume, displayStatus, transferred } from './uploadProgress';

export const currentSpeed = (task: UploadTask, now: number) =>
	displayStatus(task) === 'uploading' && now - (task.progressAt ?? 0) < 5000 ? task.speed : 0;
export const bytes = (size: number) =>
	Number.isFinite(size) && size >= 0 ? formatBytes(Math.round(size)) : 'Unknown size';

export function summarizeUploads(
	tasks: UploadTask[],
	guest: boolean,
	now: number,
	cleared?: { batchId?: string; size: number }
) {
	// Older batches remain available for copying links, but don't count toward this transfer.
	const batchId = tasks.at(-1)?.batchId;
	let total = cleared?.batchId === batchId ? (cleared?.size ?? 0) : 0;
	let sent = total;
	let speed = 0;
	let stalled = false;
	const active: UploadTask[] = [];
	const completed: UploadTask[] = [];
	const failed: UploadTask[] = [];
	const pausable: UploadTask[] = [];
	const resumable: UploadTask[] = [];
	const cancellable: UploadTask[] = [];
	const counts = {
		complete: 0,
		failed: 0,
		'awaiting-file': 0,
		uploading: 0,
		processing: 0,
		queued: 0,
		paused: 0,
		retrying: 0,
		cancelling: 0,
		cancelled: 0
	};
	for (const task of tasks) {
		const status = displayStatus(task);
		const state = status === 'completed' ? 'complete' : status;
		counts[state]++;
		if (state === 'complete') completed.push(task);
		if (state === 'failed') failed.push(task);
		if (['uploading', 'processing', 'paused', 'retrying'].includes(state)) active.push(task);
		if (canPause(task, guest)) pausable.push(task);
		if (canResume(task)) resumable.push(task);
		if (canCancel(task)) cancellable.push(task);
		// Failed and missing files have no remaining transfer until the user retries.
		if (task.batchId !== batchId || state === 'cancelled' || state === 'failed' || state === 'awaiting-file')
			continue;
		if (!Number.isFinite(task.size) || task.size < 0) continue;
		total += task.size;
		sent += state === 'complete' ? task.size : (task.size * transferred(task)) / 100;
		const rate = currentSpeed(task, now);
		if (state === 'uploading' && !rate) stalled = true;
		speed += rate;
	}
	const unfinished = active.length + counts.queued;
	const percent = total ? Math.min(100, (100 * sent) / total) : unfinished || !counts.complete ? 0 : 100;
	const running = counts.uploading + counts.queued > 0;

	const state = summaryState();
	function summaryState() {
		if (running) return 'active';
		if (counts.processing) return 'processing';
		if (counts.paused) return 'paused';
		if (counts.retrying) return 'retrying';
		if (counts.cancelling) return 'cancelling';
		if (counts['awaiting-file']) return 'waiting';
		return counts.complete || counts.failed ? 'done' : 'cancelled';
	}
	const title = {
		waiting: 'Uploads',
		active: `Uploading ${unfinished} file${unfinished === 1 ? '' : 's'}`,
		processing: 'Processing files',
		paused: 'Uploads paused',
		retrying: 'Reconnecting',
		cancelling: 'Cancelling uploads',
		done: 'Uploads finished',
		cancelled: 'Uploads cancelled'
	}[state];
	const summary = Object.entries(counts)
		.filter(([, count]) => count)
		.map(
			([label, count]) =>
				`${count} ${label === 'awaiting-file' ? 'to reselect' : label === 'complete' ? 'completed' : label}`
		)
		.join(' · ');
	const seconds = speed && Number.isFinite(total) ? Math.ceil((total - sent) / speed) : 0;
	const eta =
		seconds > 0 && !stalled && !counts.paused && !counts.processing && !counts.retrying
			? `${seconds >= 60 ? `${Math.floor(seconds / 60)}m ` : ''}${seconds % 60}s left`
			: '';
	const subtitle = speed
		? [
				counts.failed ? `${counts.failed} failed` : '',
				`${bytes(speed)}/s`,
				counts.paused ? `${counts.paused} paused` : eta
			]
				.filter(Boolean)
				.join(' · ')
		: summary;
	return {
		batchId,
		total,
		sent,
		percent,
		active,
		completed,
		failed,
		showProgress: unfinished > 0,
		pausable,
		resumable,
		cancellable,
		state,
		title,
		subtitle,
		running: counts.uploading > 0,
		counts
	};
}
