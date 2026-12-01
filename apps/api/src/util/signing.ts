import { getSetting } from '@/util/settings.ts';

const configuredSecret = (await getSetting('secret')) || process.env.JWT_SECRET;
if (process.env.NODE_ENV === 'production' && (!configuredSecret || Buffer.byteLength(configuredSecret) < 32)) {
	throw new Error('A signing secret of at least 32 bytes is required in production');
}

export const encodedSecret = new TextEncoder().encode(configuredSecret ?? 'development-only-secret');
