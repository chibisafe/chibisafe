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

/** Compares the decoded path, as the backend router does, so /api/%6dedia/ is still media. */
export function isMediaPath(pathname: string): boolean {
	let decoded = pathname;
	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		// A malformed escape never reaches a media route; keep the literal path.
	}
	return [pathname, decoded].some(
		path => /^\/api\/media(?:\/|$)/i.test(path) || publicMediaTarget(path) !== undefined
	);
}
