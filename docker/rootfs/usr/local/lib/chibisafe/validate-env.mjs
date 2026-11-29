try {
	const origin = new URL(process.env.PUBLIC_ORIGIN ?? '');
	if (origin.protocol !== 'https:' || origin.origin !== process.env.PUBLIC_ORIGIN) {
		throw new Error('PUBLIC_ORIGIN must be an HTTPS origin without a path or trailing slash');
	}
	if (Buffer.byteLength(process.env.JWT_SECRET ?? '') < 32)
		throw new Error('JWT_SECRET must contain at least 32 bytes');
	const hops = Number(process.env.FRONTEND_TRUST_PROXY_HOPS ?? '0');
	if (!Number.isSafeInteger(hops) || hops < 0)
		throw new Error('FRONTEND_TRUST_PROXY_HOPS must be a nonnegative integer');
} catch (error) {
	console.error(error instanceof Error ? error.message : 'Invalid container environment');
	process.exit(1);
}
