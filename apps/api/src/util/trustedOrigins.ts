const DEFAULT_DEVELOPMENT_ORIGINS = ['http://localhost:3001', 'http://127.0.0.1:3001'] as const;

function parseOrigins(value: string | undefined) {
	return (
		value
			?.split(',')
			.map((origin) => origin.trim())
			.filter(Boolean) ?? []
	);
}

export function getTrustedOrigins() {
	const configuredOrigins = parseOrigins(process.env.TRUSTED_ORIGINS);

	if (configuredOrigins.length > 0) {
		return configuredOrigins;
	}

	if (process.env.NODE_ENV === 'production') {
		throw new Error('TRUSTED_ORIGINS must be set in production');
	}

	return [...DEFAULT_DEVELOPMENT_ORIGINS];
}

export function isTrustedOrigin(origin: string | undefined) {
	if (!origin) {
		return true;
	}

	return getTrustedOrigins().includes(origin);
}
