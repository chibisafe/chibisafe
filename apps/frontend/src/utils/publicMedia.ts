export const PREVIEW_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif'];
export const PREVIEW_VIDEO_EXTENSIONS = ['mp4', 'webm', 'ogv', 'mov', 'm4v'];
const videoPath = new RegExp(`^/([A-Za-z0-9_-]+\\.(?:${PREVIEW_VIDEO_EXTENSIONS.join('|')}))$`, 'i');

export function thumbnailURL(
	file: { identifier: string; thumbnailVersion?: string | null },
	format: 'webp' | 'webm' = 'webp',
	mediaBase = import.meta.env?.VITE_BASE_API_URL ?? ''
): string {
	const path = `${mediaBase.replace(/\/$/, '')}/thumbnails/${encodeURIComponent(file.identifier)}.${format}`;
	return file.thumbnailVersion ? `${path}?v=${encodeURIComponent(file.thumbnailVersion)}` : path;
}

export function publicVideoFilename(pathname: string): string | undefined {
	return videoPath.exec(pathname.replace(/^\/api\/media\//, '/'))?.[1];
}

/** Public filenames match the backend media allowlist, including thumbnail formats. */
export function publicMediaTarget(pathname: string): string | undefined {
	if (/^\/[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/.test(pathname)) return `/api/media${pathname}`;
	if (/^\/thumbnails\/[A-Za-z0-9_-]+\.(?:webp|webm)$/.test(pathname)) return `/api/media${pathname}`;
}

/**
 * The backend router decodes percent-escapes before matching, so /api/%6Dedia/ serves media too.
 * Decode ASCII escapes here so every spelling of the media path receives the media policy.
 */
export function isMediaPath(pathname: string): boolean {
	const decoded = pathname.replace(/%([0-7][0-9a-f])/gi, (_, code: string) =>
		String.fromCharCode(Number.parseInt(code, 16))
	);
	return /^\/api\/media(?:\/|$)/i.test(decoded) || publicMediaTarget(pathname) !== undefined;
}
