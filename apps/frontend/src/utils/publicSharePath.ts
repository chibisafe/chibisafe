export function legacyShareTarget(pathname: string): string | undefined {
	const identifier = /^\/a\/([A-Za-z0-9_-]{1,128})\/?$/.exec(pathname)?.[1];
	return identifier ? `/share/${identifier}` : undefined;
}
