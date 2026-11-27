export function getSourceDomain(source: string | null | undefined): string | null {
	const url = source ? URL.parse(source) : null;
	if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) return null;
	return url.hostname.replace(/\.$/, '').replace(/^www\./, '');
}
