function parseTrustProxy(value: string | undefined) {
	const normalizedValue = value?.trim();

	if (!normalizedValue || normalizedValue === 'false') {
		return false;
	}

	if (normalizedValue === 'true') {
		if (process.env.NODE_ENV === 'production') {
			throw new Error('TRUST_PROXY=true is not allowed in production; configure explicit proxy hops or addresses');
		}

		return true;
	}

	if (/^\d+$/.test(normalizedValue)) {
		const trustedHops = Number(normalizedValue);
		return (_address: string, hop: number) => hop < trustedHops;
	}

	const proxies = normalizedValue
		.split(',')
		.map((proxy) => proxy.trim())
		.filter(Boolean);

	if (proxies.length === 0) {
		return false;
	}

	return proxies.length === 1 ? proxies[0] : proxies;
}

export function getTrustProxy() {
	return parseTrustProxy(process.env.TRUST_PROXY);
}
