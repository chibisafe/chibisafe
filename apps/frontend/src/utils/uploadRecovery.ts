import type { UploadTask } from '@/store/uploads';
import { array, integer, minValue, number, object, optional, parse, pipe, string } from 'valibot';

const checkpointSchema = array(
	object({
		id: string(),
		name: string(),
		size: pipe(number(), integer(), minValue(0)),
		lastModified: number(),
		fingerprint: string(),
		chunkSize: pipe(number(), integer(), minValue(1)),
		sessionUuid: optional(string()),
		totalChunks: optional(pipe(number(), integer(), minValue(1))),
		expiresAt: optional(string()),
		destination: object({ folderUuid: optional(string()), tagUuid: optional(string()) })
	})
);

export function serializeUploads(tasks: readonly UploadTask[]) {
	return JSON.stringify(
		tasks
			.filter(task => !['completed', 'cancelled'].includes(task.status))
			.map(task => ({
				id: task.id,
				name: task.name,
				size: task.size,
				lastModified: task.lastModified,
				fingerprint: task.fingerprint,
				chunkSize: task.chunkSize,
				sessionUuid: task.sessionUuid,
				totalChunks: task.totalChunks,
				expiresAt: task.expiresAt,
				destination: task.destination
			}))
	);
}
export function restoreUploads(value: string | null): UploadTask[] {
	if (!value) return [];
	return parse(checkpointSchema, JSON.parse(value)).map(task => ({
		...task,
		status: 'awaiting-file',
		percent: 0,
		speed: 0
	}));
}

// Bounded identity check, not a whole-file integrity checksum. Never copy file contents into storage.
export async function fingerprintFile(file: File) {
	const sampleSize = 64 * 1024;
	const sample = file.size <= sampleSize * 2 ? file : new Blob([file.slice(0, sampleSize), file.slice(-sampleSize)]);
	const bytes = await sample.arrayBuffer();
	// LAN HTTP origins may have getRandomValues but no SubtleCrypto. Recovery is an identity hint,
	// not a security checksum, so a bounded non-cryptographic fallback keeps uploads usable there.
	if (!globalThis.crypto?.subtle) {
		let first = 0x811c9dc5;
		let second = 0x9e3779b9;
		for (const byte of new Uint8Array(bytes)) {
			first = Math.imul(first ^ byte, 0x01000193);
			second = Math.imul(second ^ byte, 0x01000193);
		}
		return `sample:${(first >>> 0).toString(16)}:${(second >>> 0).toString(16)}`;
	}
	const hash = await crypto.subtle.digest('SHA-256', bytes);
	return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}
export function matchesUpload(task: UploadTask, file: File, fingerprint: string) {
	return (
		task.name === file.name &&
		task.size === file.size &&
		task.lastModified === file.lastModified &&
		task.fingerprint === fingerprint
	);
}
