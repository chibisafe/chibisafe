export function oauthUrls() {
	const configured = process.env.PUBLIC_ORIGIN;
	if (!configured && process.env.NODE_ENV === 'production') throw new Error('PUBLIC_ORIGIN is required for OAuth');
	const url = new URL(configured ?? 'http://localhost:3001');
	const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
	if (
		url.username ||
		url.password ||
		url.pathname !== '/' ||
		url.search ||
		url.hash ||
		(url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback && process.env.NODE_ENV !== 'production'))
	) {
		throw new Error('PUBLIC_ORIGIN must be an HTTPS origin (HTTP loopback is allowed in development)');
	}
	return {
		origin: url.origin,
		issuer: url.origin,
		resource: `${url.origin}/api/mcp`,
		metadata: `${url.origin}/.well-known/oauth-protected-resource/api/mcp`,
		authorize: `${url.origin}/api/oauth/authorize`,
		token: `${url.origin}/api/oauth/token`,
		register: `${url.origin}/api/oauth/register`,
		revoke: `${url.origin}/api/oauth/revoke`,
	};
}

export function isMcpOriginAllowed(origin: string | undefined) {
	if (!origin) return true;
	return [
		oauthUrls().origin,
		'https://chatgpt.com',
		'https://claude.ai',
		...(process.env.MCP_ALLOWED_ORIGINS?.split(',')
			.map((value) => value.trim())
			.filter(Boolean) ?? []),
	].includes(origin);
}
