import { createServerClient } from '@/lib/openAPIServer';

export async function loadPublicFolder(shareIdentifier: string, signal?: AbortSignal) {
	// Public previews never forward either the visitor's session or a rotated backend cookie.
	const client = createServerClient({ sessionToken: '', acceptCookies: false });
	const { data, error, response } = await client.GET('/api/v1/folders/public/{shareIdentifier}', {
		params: { path: { shareIdentifier } },
		signal
	});
	if (response.status === 404) return null;
	if (error || !data) throw new Error(error?.message ?? 'Unable to load this shared folder. Please try again.');
	return data;
}
