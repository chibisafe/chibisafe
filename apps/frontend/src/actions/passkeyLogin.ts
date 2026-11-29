import { openAPIServer } from '@/lib/openAPIServer';
import { acceptSessionCookie } from '@/utils/sessionCookie.server';
import { createServerFn } from '@tanstack/react-start';
import * as v from 'valibot';

const verificationSchema = v.object({
	challengeId: v.string(),
	credential: v.object({
		id: v.string(),
		rawId: v.string(),
		type: v.literal('public-key'),
		clientExtensionResults: v.optional(v.unknown()),
		authenticatorAttachment: v.optional(v.nullable(v.string())),
		response: v.object({
			authenticatorData: v.string(),
			clientDataJSON: v.string(),
			signature: v.string(),
			userHandle: v.optional(v.string())
		})
	})
});

export const verifyPasskeyLogin = createServerFn({ method: 'POST' })
	.validator((data: unknown) => v.parse(verificationSchema, data))
	.handler(async ({ data }) => {
		const result = await openAPIServer.POST('/api/v1/auth/passkey/login-verify', { body: data });
		if (!result.response.ok) return { error: result.error?.message ?? 'Passkey sign-in failed.' };
		if (!acceptSessionCookie(result.response)) return { error: 'The server did not provide a session cookie.' };
		return { error: null };
	});
