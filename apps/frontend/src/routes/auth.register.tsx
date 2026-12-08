import { register } from '@/actions/register';
import { Link } from '@/components/Link';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { openAPIServer } from '@/lib/openAPIServer';
import { newPasswordDescription } from '@/utils/account';
import { sanitizeRedirectPath } from '@/utils/auth';
import { createFileRoute } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { startTransition, useActionState, useState } from 'react';

const registrationStatus = createServerFn().handler(async () => {
	try {
		const { data } = await openAPIServer.GET('/api/v1/settings');
		return data?.registrationEnabled?.value ?? null;
	} catch {
		return null;
	}
});

export const Route = createFileRoute('/auth/register')({
	validateSearch: (search: Record<string, unknown>) => ({
		invite: typeof search.invite === 'string' ? search.invite.slice(0, 200) : '',
		redirect_url: typeof search.redirect_url === 'string' ? search.redirect_url : undefined
	}),
	loader: () => registrationStatus(),
	head: () => ({ meta: [{ title: 'Create account | chibisafe' }, { name: 'referrer', content: 'no-referrer' }] }),
	component: Registration
});

function Registration() {
	const { invite, redirect_url } = Route.useSearch();
	const enabled = Route.useLoaderData();
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [confirmation, setConfirmation] = useState('');
	const [inviteCode, setInviteCode] = useState(invite);
	const [state, action, pending] = useActionState(register, { error: null });
	return (
		<main className="flex min-h-dvh items-center justify-center px-4 py-10">
			<form
				onSubmit={event => {
					event.preventDefault();
					const data = new FormData(event.currentTarget);
					startTransition(() => action(data));
				}}
				className="card flex w-full max-w-md flex-col gap-5 p-6 sm:p-8"
			>
				<header>
					<h1 className="text-2xl font-semibold text-highlight">Create your account</h1>
					<p className="mt-2 text-sm text-muted-foreground">
						{enabled === false
							? 'You’ll need an invitation to join this instance.'
							: 'A home for your files, ready when you are.'}
					</p>
				</header>
				<input type="hidden" name="redirect_url" value={sanitizeRedirectPath(redirect_url)} />
				<TextField
					label="Username"
					name="username"
					value={username}
					onChange={setUsername}
					autoComplete="username"
					isRequired
					minLength={3}
					maxLength={24}
					pattern="[a-zA-Z0-9_]+"
					description="3–24 letters, numbers, or underscores."
					isDisabled={pending}
				/>
				<TextField
					label="Password"
					name="password"
					value={password}
					onChange={setPassword}
					type="password"
					autoComplete="new-password"
					isRevealable
					isRequired
					minLength={12}
					description={newPasswordDescription}
					isDisabled={pending}
				/>
				<TextField
					label="Confirm password"
					name="confirmation"
					value={confirmation}
					onChange={setConfirmation}
					type="password"
					autoComplete="new-password"
					isRevealable
					isRequired
					isDisabled={pending}
				/>
				<TextField
					label={enabled === false ? 'Invitation code' : 'Invitation code (if required)'}
					name="inviteCode"
					value={inviteCode}
					onChange={setInviteCode}
					maxLength={200}
					autoComplete="off"
					isRequired={enabled === false}
					isDisabled={pending}
				/>
				{state.error && (
					<p role="alert" className="text-sm text-base-sunset-400">
						{state.error}
					</p>
				)}
				<Button type="submit" variant="filled" isDisabled={pending}>
					{pending ? 'Creating account…' : 'Create account'}
				</Button>
				<Link
					href={`/auth/login?${new URLSearchParams({ redirect_url: sanitizeRedirectPath(redirect_url) })}`}
					className="text-center text-sm text-accent"
				>
					Already have an account? Sign in
				</Link>
			</form>
		</main>
	);
}
