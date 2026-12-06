import { openAPIClient, publicAPIClient } from '@/lib/openAPIClient';
import { expireBrowserSession } from '@/utils/sessionExpiry';
import { SessionExpiredError } from '@/utils/sessionQueries';
import { type UploadProgress, createUploadProgress } from './uploadProgress';
import { parseDirectUpload } from './uploadResult';

// Session creation accepts a positive client-selected chunk size in bytes.
export const DEFAULT_UPLOAD_CHUNK_SIZE = 90 * 1024 * 1024;
const DIRECT_GUEST_UPLOAD_LIMIT = 90 * 1024 * 1024;
const GUEST_CHUNK_SIZE = 8 * 1024 * 1024;

export type UploadDestination = { folderUuid?: string; tagUuid?: string };
export type UploadSessionDescriptor = {
	sessionUuid: string;
	sessionToken?: string;
	totalChunks: number;
	expiresAt: string;
	transport?: 's3';
};
export type { UploadProgress } from './uploadProgress';

export function chunkRanges(size: number, chunkSize: number) {
	if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) throw new Error('Invalid upload chunk size.');
	return Array.from({ length: Math.max(1, Math.ceil(size / chunkSize)) }, (_, index) => ({
		start: index * chunkSize,
		end: Math.min(size, (index + 1) * chunkSize)
	}));
}

/** Binary endpoints advertise JSON in OpenAPI, but the backend consumes multipart.
 * Keep this transport explicit, without casting a FormData object to the generated JSON type. */
export function sendMultipart({
	url,
	method,
	body,
	signal,
	headers = {},
	expectedStatus,
	requiresSession = true,
	onProgress
}: {
	url: string;
	method: 'POST' | 'PUT';
	body: FormData | Blob;
	signal: AbortSignal;
	headers?: Record<string, string>;
	expectedStatus?: number;
	requiresSession?: boolean;
	onProgress: (loaded: number, total: number) => void;
}) {
	return new Promise<unknown>((resolve, reject) => {
		if (signal.aborted) {
			reject(new DOMException('Upload paused', 'AbortError'));
			return;
		}
		const xhr = new XMLHttpRequest();
		const abort = () => xhr.abort();
		const cleanup = () => signal.removeEventListener('abort', abort);
		xhr.open(method, url);
		xhr.withCredentials = body instanceof FormData;
		xhr.timeout = 10 * 60 * 1000;
		for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
		xhr.upload.onprogress = event => {
			if (event.lengthComputable) onProgress(event.loaded, event.total);
		};
		xhr.onload = () => {
			cleanup();
			if (xhr.status === 401 && requiresSession) {
				reject(new SessionExpiredError());
				expireBrowserSession();
				return;
			}
			if (expectedStatus === undefined ? xhr.status >= 200 && xhr.status < 300 : xhr.status === expectedStatus) {
				let data: unknown;
				try {
					data = xhr.responseText ? JSON.parse(xhr.responseText) : undefined;
				} catch {
					/* Not a JSON response. */
				}
				resolve(data);
				return;
			}
			let message = `Upload failed (${xhr.status}).`;
			try {
				const data: unknown = JSON.parse(xhr.responseText);
				if (data && typeof data === 'object' && 'message' in data && typeof data.message === 'string')
					message = data.message;
			} catch {
				/* A proxy can return a non-JSON error. */
			}
			reject(new UploadRequestError(message, xhr.status));
		};
		xhr.onerror = () => {
			cleanup();
			reject(new UploadRequestError('Upload connection failed.', 0));
		};
		xhr.ontimeout = () => {
			cleanup();
			reject(new UploadRequestError('Upload timed out.', 408));
		};
		xhr.onabort = () => {
			cleanup();
			reject(new DOMException('Upload paused', 'AbortError'));
		};
		signal.addEventListener('abort', abort, { once: true });
		xhr.send(body);
	});
}

export function guestUploadHeaders(token?: string) {
	return { 'x-files-user': 'anonymous', ...(token ? { 'x-upload-session-token': token } : {}) };
}

export async function transferGuestUpload(options: Parameters<typeof transferUpload>[0]) {
	const {
		files: [file],
		signal,
		onProgress
	} = options;
	if (!file) throw new Error('Choose a file.');
	try {
		if (file.size >= DIRECT_GUEST_UPLOAD_LIMIT) {
			const result = await transferUpload({
				...options,
				destination: {},
				chunkSize: GUEST_CHUNK_SIZE,
				guest: true
			});
			if (!result) throw new Error('The server did not return a link for this upload.');
			return result;
		}
		const body = new FormData();
		body.append('file', file, file.name);
		const progress = createUploadProgress(file.size, onProgress);
		const response = await sendMultipart({
			url: '/api/v1/upload',
			method: 'POST',
			body,
			signal,
			headers: guestUploadHeaders(),
			requiresSession: false,
			onProgress: (loaded, total) => progress(0, (file.size * loaded) / total)
		});
		const result = parseDirectUpload(response);
		if (!result) throw new Error('The server did not return a link for this upload.');
		return result;
	} catch (error) {
		if (error instanceof UploadRequestError && error.status === 401)
			throw new Error('Guest uploads are unavailable. Sign in to upload.');
		throw error;
	}
}

export async function readUploadSession(
	uuid: string,
	signal?: AbortSignal,
	client = openAPIClient,
	sessionToken?: string
) {
	const { data, error, response } = await client.GET('/api/v1/upload-sessions/{uuid}', {
		params: { path: { uuid } },
		headers: sessionToken ? guestUploadHeaders(sessionToken) : undefined,
		signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(30_000)])
	});
	if (error || !data)
		throw new UploadRequestError(error?.message ?? 'Unable to read upload session.', response.status);
	return data;
}

export async function transferUpload({
	files,
	destination,
	chunkSize,
	sessionUuid,
	sessionToken,
	guest = false,
	signal,
	onSession,
	onProgress,
	onAssembling,
	client = guest ? publicAPIClient : openAPIClient
}: {
	files: File[];
	destination: UploadDestination;
	chunkSize: number;
	sessionUuid?: string;
	sessionToken?: string;
	guest?: boolean;
	signal: AbortSignal;
	onSession: (session: UploadSessionDescriptor) => void;
	onProgress: (progress: UploadProgress) => void;
	onAssembling: (error?: string) => void;
	client?: typeof openAPIClient;
}): Promise<undefined | { fileUuid: string; storedFilename: string }> {
	const file = files[0];
	if (!file) throw new Error('Choose a file.');
	const size = files.reduce((total, item) => total + item.size, 0);
	const progress = createUploadProgress(size, onProgress);
	const destinationHeaders: Record<string, string> = {};
	if (destination.folderUuid) destinationHeaders['chibi-folder-uuid'] = destination.folderUuid;
	if (destination.tagUuid) destinationHeaders['chibi-tag-uuid'] = destination.tagUuid;
	if (files.length !== 1) throw new Error('Each upload task must contain one file.');
	// Session creation requires a positive total size. Empty files use the whole-file endpoint.
	if (file.size === 0) {
		const body = new FormData();
		body.append('file', file, file.name);
		const result = await sendMultipart({
			url: '/api/v1/upload',
			method: 'POST',
			body,
			signal,
			headers: destinationHeaders,
			onProgress: () => progress(0)
		});
		return parseDirectUpload(result);
	}
	if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) throw new Error('Invalid upload chunk size.');
	const totalChunks = Math.ceil(file.size / chunkSize);
	let uuid = sessionUuid;
	let token = sessionToken;
	if (guest && uuid && !token) throw new Error('The guest upload token is missing. Start again.');
	let session: Awaited<ReturnType<typeof readUploadSession>>;
	if (!uuid) {
		const { data, error, response } = await client.POST('/api/v1/upload-sessions', {
			body: { filename: file.name, totalSize: file.size, chunkSize, ...destination },
			headers: guest ? guestUploadHeaders() : undefined,
			signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)])
		});
		if (error || !data)
			throw new UploadRequestError(error?.message ?? 'Unable to create upload session.', response.status);
		uuid = data.sessionUuid;
		token = data.sessionToken;
		if (guest && !token) throw new Error('The server did not return a guest upload token.');
		onSession(data);
		session = { ...data, status: 'pending', receivedChunks: [] };
	} else {
		session = await readUploadSession(uuid, signal, client, token);
		onSession({ ...session, sessionToken: token });
	}
	if (session.status === 'completed') return parseDirectUpload(session.result);
	if (session.totalChunks !== totalChunks)
		throw new Error('The saved chunk size does not match this session. Start again.');
	if (session.status === 'failed' || session.status === 'expired')
		throw new Error(`Upload session ${session.status}. Start again to create a new session.`);
	const received = new Set(session.receivedChunks);
	let uploaded = session.receivedChunks.reduce(
		(total, index) => total + Math.max(0, Math.min(chunkSize, file.size - index * chunkSize)),
		0
	);
	progress(uploaded);
	if (session.status === 'pending')
		for (let index = 0; index < totalChunks; index++) {
			if (received.has(index)) continue;
			const start = index * chunkSize;
			const end = Math.min(file.size, start + chunkSize);
			const part = file.slice(start, end);
			const direct = session.transport === 's3';
			try {
				let url: string;
				let body: FormData | Blob;
				if (direct) {
					const { data, error, response } = await client.POST(
						'/api/v1/upload-sessions/{uuid}/parts/{index}',
						{
							params: { path: { uuid, index } },
							headers: guest ? guestUploadHeaders(token) : undefined,
							signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)])
						}
					);
					if (error || !data)
						throw new UploadRequestError(error?.message ?? 'Unable to sign upload part.', response.status);
					url = data.url;
					body = part;
				} else {
					url = `/api/v1/upload-sessions/${encodeURIComponent(uuid)}/chunks/${index}`;
					const form = new FormData();
					form.append('file', part, file.name);
					body = form;
				}
				await sendMultipart({
					url,
					method: 'PUT',
					body,
					signal,
					expectedStatus: direct ? 200 : 204,
					headers: guest && !direct ? guestUploadHeaders(token) : undefined,
					requiresSession: !guest && !direct,
					onProgress: (loaded, total) =>
						progress(uploaded, uploaded + (end - start) * Math.min(1, loaded / total))
				});
			} catch (error) {
				signal.throwIfAborted();
				if (error instanceof SessionExpiredError) throw error;
				// A lost response may mean the chunk committed, or final assembly already started.
				const latest = await readUploadSession(uuid, signal, client, token);
				if (latest.status === 'completed') return parseDirectUpload(latest.result);
				if (latest.status === 'failed' || latest.status === 'expired')
					throw new Error(`Upload session ${latest.status}.`);
				if (latest.status === 'assembling') {
					session = latest;
					break;
				}
				if (!latest.receivedChunks.includes(index)) throw error;
			}
			uploaded += end - start;
			progress(uploaded);
		}

	if (session.transport === 's3' && session.status === 'pending') {
		const { error, response } = await client.POST('/api/v1/upload-sessions/{uuid}/complete', {
			params: { path: { uuid } },
			headers: guest ? guestUploadHeaders(token) : undefined,
			signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)])
		});
		if (error || !response.ok)
			throw new UploadRequestError(error?.message ?? 'Unable to complete upload session.', response.status);
	}

	onAssembling();
	// Polling also handles completion if an SSE connection was interrupted.
	let pollFailures = 0;
	while (session.status !== 'completed') {
		await new Promise<void>((resolve, reject) => {
			const abort = () => {
				clearTimeout(timer);
				reject(new DOMException('Upload paused', 'AbortError'));
			};
			const timer = setTimeout(
				() => {
					signal.removeEventListener('abort', abort);
					resolve();
				},
				Math.min(30_000, 1000 * 2 ** Math.min(pollFailures, 5))
			);
			if (signal.aborted) abort();
			else signal.addEventListener('abort', abort, { once: true });
		});
		try {
			session = await readUploadSession(uuid, signal, client, token);
			pollFailures = 0;
			onAssembling();
		} catch (error) {
			signal.throwIfAborted();
			if (!isRetryableUploadError(error)) throw error;
			pollFailures++;
			onAssembling('Unable to check processing status. Checking again automatically…');
			continue;
		}
		if (session.status === 'failed' || session.status === 'expired')
			throw new Error(`Upload session ${session.status}.`);
	}
	return parseDirectUpload(session.result);
}

export class UploadRequestError extends Error {
	constructor(
		message: string,
		readonly status: number
	) {
		super(message);
	}
}
export function isRetryableUploadError(error: unknown) {
	return (
		error instanceof TypeError ||
		(error instanceof Error && error.name === 'TimeoutError') ||
		(error instanceof UploadRequestError && [0, 408, 429, 500, 502, 503, 504].includes(error.status))
	);
}
