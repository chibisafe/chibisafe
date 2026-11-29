import { verifyPasskeyLogin } from '@/actions/passkeyLogin';
import { Button } from '@/components/ui/Button';
import { publicAPIClient } from '@/lib/openAPIClient';
import { accountError, requireSuccess } from '@/utils/account';
import { sanitizeRedirectPath } from '@/utils/auth';
import { authenticationOptionsSchema } from '@/utils/passkeys';
import { broadcastIdentityChange } from '@/utils/sessionExpiry';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import { FingerprintIcon } from 'lucide-react';
import { useState } from 'react';
import * as v from 'valibot';

export function PasskeyLoginButton({
	redirectPath,
	isDisabled
}: { readonly redirectPath: string; readonly isDisabled?: boolean }) {
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	return (
		<div className="space-y-3">
			<Button
				className="w-full"
				isDisabled={isDisabled || pending}
				onPress={async () => {
					setPending(true);
					setError(null);
					try {
						if (!window.isSecureContext || !browserSupportsWebAuthn())
							throw new Error('Passkeys require a supported browser on HTTPS or localhost.');
						const data = requireSuccess(await publicAPIClient.POST('/api/v1/auth/passkey/login-options'));
						const options = v.safeParse(authenticationOptionsSchema, data.options);
						if (!options.success) throw new Error('The server returned invalid passkey options.');
						const credential = await startAuthentication({ optionsJSON: options.output });
						const result = await verifyPasskeyLogin({
							data: { credential, challengeId: data.challengeId }
						});
						if (result.error) throw new Error(result.error);
						broadcastIdentityChange();
						window.location.assign(sanitizeRedirectPath(redirectPath));
					} catch (error) {
						setError(accountError(error));
					} finally {
						setPending(false);
					}
				}}
			>
				<FingerprintIcon aria-hidden className="size-4" />
				{pending ? 'Waiting for passkey…' : 'Sign in with a passkey'}
			</Button>
			{error && (
				<p role="alert" className="text-sm text-base-sunset-400">
					{error}
				</p>
			)}
		</div>
	);
}
