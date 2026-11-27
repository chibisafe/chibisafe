import { getSetting } from '@/util/settings.ts';

export async function publicZipDownloadsEnabled() {
	const [zipping, publicZipping] = await Promise.all([
		getSetting('zippingEnabled'),
		getSetting('publicZipDownloadsEnabled'),
	]);
	return zipping && publicZipping;
}
