import { getSetting, getSiteName } from '@/util/settings.ts';

export const getWebAuthnConfig = async () => {
	const siteUrl = process.env.PUBLIC_ORIGIN ?? (await getSetting('siteUrl'));
	const url = new URL(siteUrl);
	if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
		throw new Error('Passkeys require an HTTPS PUBLIC_ORIGIN in production');
	}

	return {
		rpID: url.hostname,
		rpName: await getSiteName(),
		expectedOrigin: url.origin,
	};
};
