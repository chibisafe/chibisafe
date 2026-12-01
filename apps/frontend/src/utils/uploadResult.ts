import { object, safeParse, string } from 'valibot';

const completedSession = object({ sessionUuid: string(), fileUuid: string(), filename: string() });
export function parseCompletedUpload(value: unknown) {
	const result = safeParse(completedSession, value);
	return result.success ? result.output : undefined;
}
export function uploadFileUrl(filename: string) {
	const path = `${import.meta.env.VITE_BASE_API_URL.replace(/\/$/, '')}/${encodeURIComponent(filename)}`;
	return typeof window === 'undefined' ? path : new URL(path, window.location.origin).href;
}

const directUpload = object({ uuid: string(), filename: string() });
export function parseDirectUpload(value: unknown) {
	const result = safeParse(directUpload, value);
	return result.success ? { fileUuid: result.output.uuid, storedFilename: result.output.filename } : undefined;
}
