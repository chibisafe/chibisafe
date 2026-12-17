import { PREVIEW_VIDEO_EXTENSIONS } from '@/utils/publicMedia';

export function uploadMediaKind(name: string, mimeType = '') {
	if (mimeType.startsWith('image/')) return 'image';
	if (mimeType.startsWith('video/')) return 'video';
	if (mimeType.startsWith('audio/')) return 'audio';
	if (mimeType && mimeType !== 'application/octet-stream') return;
	const extension = name.split('.').pop()?.toLowerCase();
	if (!extension || !name.includes('.')) return;
	if (PREVIEW_VIDEO_EXTENSIONS.includes(extension) || extension === 'mkv') return 'video';
	if (['mp3', 'm4a', 'flac', 'opus', 'ogg', 'wav', 'aac', 'aiff'].includes(extension)) return 'audio';
	if (['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'bmp', 'heic'].includes(extension)) return 'image';
}

function drawThumbnail(source: ImageBitmap | HTMLVideoElement, width: number, height: number) {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 96;
	const context = canvas.getContext('2d');
	if (!context || !width || !height) return;
	const side = Math.min(width, height);
	context.drawImage(source, (width - side) / 2, (height - side) / 2, side, side, 0, 0, 96, 96);
	return new Promise<Blob | undefined>(resolve =>
		canvas.toBlob(blob => resolve(blob ?? undefined), 'image/webp', 0.75)
	);
}

async function videoThumbnail(file: File) {
	const video = document.createElement('video');
	const url = URL.createObjectURL(file);
	video.muted = true;
	video.playsInline = true;
	video.preload = 'auto';
	// A broken video must not block the serial preview queue.
	const timeout = AbortSignal.timeout(5000);
	try {
		await new Promise<void>((resolve, reject) => {
			timeout.onabort = () => reject(timeout.reason);
			video.onerror = () => reject(video.error);
			video.onloadedmetadata = () => {
				if (Number.isFinite(video.duration) && video.duration > 0) {
					video.onseeked = () => resolve();
					video.currentTime = Math.min(1, video.duration / 4);
				} else {
					video.onloadeddata = () => resolve();
				}
			};
			video.src = url;
		});
		return drawThumbnail(video, video.videoWidth, video.videoHeight);
	} finally {
		timeout.onabort = null;
		video.onerror = video.onloadedmetadata = video.onloadeddata = video.onseeked = null;
		video.removeAttribute('src');
		video.load();
		URL.revokeObjectURL(url);
	}
}

async function audioArtwork(file: File) {
	const { parseBlob, selectCover } = await import('music-metadata');
	const { common } = await parseBlob(file);
	const cover = selectCover(common.picture);
	if (cover) return new Blob([new Uint8Array(cover.data)], { type: cover.format });
}

// Retain only a small preview after completion, never the original File.
export async function createUploadThumbnail(file: File): Promise<Blob | undefined> {
	if (typeof document === 'undefined') return;
	const kind = uploadMediaKind(file.name, file.type);
	if (!kind) return;
	let bitmap: ImageBitmap | undefined;
	try {
		if (kind === 'video') return await videoThumbnail(file);
		const source = kind === 'audio' ? await audioArtwork(file) : file;
		if (!source) return;
		bitmap = await createImageBitmap(source, { resizeWidth: 96, resizeQuality: 'low' });
		return drawThumbnail(bitmap, bitmap.width, bitmap.height);
	} catch {
		return undefined;
	} finally {
		bitmap?.close();
	}
}
