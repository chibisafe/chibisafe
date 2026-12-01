/** Public filenames match the backend media allowlist, including thumbnail formats. */
export function publicMediaTarget(pathname: string): string | undefined {
	if (/^\/[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/.test(pathname)) return `/api/media${pathname}`;
	if (/^\/thumbnails\/[A-Za-z0-9_-]+\.(?:webp|webm)$/.test(pathname)) return `/api/media${pathname}`;
}

export function isMediaPath(pathname: string): boolean {
	return /^\/api\/media(?:\/|$)/i.test(pathname) || publicMediaTarget(pathname) !== undefined;
}
