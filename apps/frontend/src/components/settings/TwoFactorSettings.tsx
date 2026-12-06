import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { Button } from '@/components/ui/Button';
import { Form } from '@/components/ui/Form';
import { TextField } from '@/components/ui/TextField';
import { useViewer } from '@/hooks/useViewer';
import { openAPIClient } from '@/lib/openAPIClient';
import { accountError, requireSuccess } from '@/utils/account';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';

type Setup =
	| { kind: 'idle' }
	| { kind: 'setup'; secret: string; qrCode: string }
	| { kind: 'recovery'; codes: string[] };

const path = '/api/v1/auth/two-factor';

export function TwoFactorSettings() {
	const viewer = useViewer();
	const client = useQueryClient();
	const queryKey = ['account', viewer?.uuid, 'two-factor'];
	const query = useQuery({
		queryKey,
		queryFn: async () => requireSuccess(await openAPIClient.GET(path))
	});
	const [step, setStep] = useState<Setup>({ kind: 'idle' });
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const enabled = query.data?.enabled;

	async function mutate(action: () => Promise<void>) {
		if (pending) return;
		setPending(true);
		setError(null);
		try {
			await action();
		} catch (error) {
			setError(accountError(error));
		} finally {
			setPending(false);
		}
	}

	function save(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const body = { password: String(data.get('password') ?? ''), code: String(data.get('code') ?? '') };
		void mutate(async () => {
			if (step.kind === 'setup') {
				const result = requireSuccess(await openAPIClient.POST('/api/v1/auth/two-factor/confirm', { body }));
				client.setQueryData(queryKey, { enabled: true });
				setStep({ kind: 'recovery', codes: result.recoveryCodes });
			} else {
				const result = await openAPIClient.DELETE(path, { body });
				if (!result.response.ok) throw new Error(accountError(result.error));
				client.setQueryData(queryKey, { enabled: false });
				setStep({ kind: 'idle' });
			}
		});
	}

	return (
		<section className="mt-8 space-y-4 border-t border-white/7 pt-6">
			<h4 className="text-lg font-semibold text-highlight">Two-factor authentication</h4>
			<p className="text-sm text-muted-foreground">
				{enabled ? 'Enabled for password sign-in.' : 'Use an authenticator app to verify password sign-ins.'}
			</p>
			<AccountFeedback
				error={query.error}
				pending={query.isPending}
				onRetry={() => void query.refetch()}
				loadingLabel="Loading two-factor authentication settings"
			>
				{!enabled && step.kind === 'idle' && (
					<Button
						variant="filled"
						isDisabled={pending}
						onPress={() =>
							void mutate(async () => {
								const setup = requireSuccess(await openAPIClient.POST('/api/v1/auth/two-factor/setup'));
								setStep({ kind: 'setup', ...setup });
							})
						}
					>
						Set up authenticator
					</Button>
				)}
				{step.kind === 'setup' && (
					<div className="space-y-2 text-sm">
						<p>Scan this QR code or enter the setup key in your authenticator app.</p>
						<img src={step.qrCode} width={208} height={208} alt="Authenticator setup QR code" />
						<p className="text-muted-foreground">Setup key</p>
						<code className="break-all">{step.secret}</code>
					</div>
				)}
				{step.kind === 'recovery' && (
					<div className="space-y-3 text-sm">
						<p>Save these recovery codes somewhere safe. Each code works once and is shown only here.</p>
						<ul className="grid gap-2 rounded-md bg-background p-4 font-mono break-all sm:grid-cols-2">
							{step.codes.map(code => (
								<li key={code}>{code}</li>
							))}
						</ul>
						<Button onPress={() => setStep({ kind: 'idle' })}>I saved my recovery codes</Button>
					</div>
				)}
				{(step.kind === 'setup' || (step.kind === 'idle' && enabled)) && (
					<Form key={step.kind} className="max-w-md gap-4" onSubmit={save}>
						<input type="hidden" name="username" autoComplete="username" value={viewer?.username} />
						<TextField
							label="Current password"
							name="password"
							type="password"
							autoComplete="current-password"
							isRequired
						/>
						<TextField
							label={
								step.kind === 'setup'
									? 'Six-digit authenticator code'
									: 'Authenticator or recovery code'
							}
							name="code"
							autoComplete="one-time-code"
							maxLength={step.kind === 'setup' ? 6 : 64}
							inputMode={step.kind === 'setup' ? 'numeric' : 'text'}
							pattern={step.kind === 'setup' ? '[0-9]{6}' : undefined}
							isRequired
						/>
						<div className="flex flex-wrap gap-2">
							<Button type="submit" variant="filled" isDisabled={pending}>
								{step.kind === 'setup'
									? 'Enable two-factor authentication'
									: 'Turn off two-factor authentication'}
							</Button>
							{step.kind === 'setup' && (
								<Button
									isDisabled={pending}
									onPress={() => {
										setError(null);
										setStep({ kind: 'idle' });
									}}
								>
									Cancel
								</Button>
							)}
						</div>
					</Form>
				)}
				{error && (
					<p role="alert" className="mt-3 text-sm text-base-sunset-400">
						{error}
					</p>
				)}
			</AccountFeedback>
		</section>
	);
}
