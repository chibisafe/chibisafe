import { createHash } from 'node:crypto';
import { createServerClient } from '@/lib/openAPIServer';

export async function loadPublicSiteSettings(signal?: AbortSignal) {
	const timeout = AbortSignal.timeout(3_000);
	const client = createServerClient({ sessionToken: '', acceptCookies: false });
	const settings = await client
		.GET('/api/v1/settings', { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
		.then(result => result.data)
		.catch(() => undefined);
	const siteName = settings?.siteName?.value.trim() || 'chibisafe';
	return {
		siteName,
		sharingImageVersion: `3-${createHash('sha256').update(siteName).digest('hex').slice(0, 16)}`,
		minimalist: settings?.useMinimalHomepage?.value === true,
		maxSize: settings?.uploadMaxSize?.value,
		guestEnabled: settings?.anonymousUploadsEnabled?.value,
		registrationEnabled: settings?.registrationEnabled?.value ?? null
	};
}
