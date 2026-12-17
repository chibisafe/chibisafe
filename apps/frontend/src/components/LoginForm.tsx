'use client';

import { login } from '@/actions/login';
import { Link } from '@/components/Link';
import { PasskeyLoginButton } from '@/components/PasskeyLoginButton';
import { useHydrated } from '@tanstack/react-router';
import { startTransition, useActionState } from 'react';
import { Button } from './ui/Button';
import { TextField } from './ui/TextField';

export const LoginForm = ({ redirectPath }: { readonly redirectPath: string }) => {
	// Before hydration a native POST would reload this route without running the login action.
	const hydrated = useHydrated();
	const [state, formAction, isPending] = useActionState(login, { error: null });

	return (
		<form
			method="post"
			className="flex w-full max-w-md flex-col gap-4 card p-6 sm:p-8"
			onSubmit={event => {
				event.preventDefault();
				const values = new FormData(event.currentTarget);
				startTransition(() => formAction(values));
			}}
		>
			<h1 className="text-2xl font-semibold text-highlight">Welcome back</h1>
			<input type="hidden" name="redirect_url" value={redirectPath} />
			{state.error ? (
				<p role="alert" className="text-sm text-red-600">
					{state.error}
				</p>
			) : null}
			<TextField label="Username" name="username" autoComplete="username" isRequired />
			<TextField
				label="Password"
				type="password"
				isRevealable
				name="password"
				autoComplete="current-password"
				isRequired
			/>
			{state.requiresCode && (
				<TextField
					label="Authenticator or recovery code"
					name="code"
					autoComplete="one-time-code"
					maxLength={64}
				/>
			)}
			<Button type="submit" variant="filled" isDisabled={!hydrated || isPending}>
				{!hydrated ? 'Loading…' : isPending ? 'Logging in...' : 'Login'}
			</Button>
			<PasskeyLoginButton redirectPath={redirectPath} isDisabled={!hydrated || isPending} />
			<Link
				href={`/auth/register?${new URLSearchParams({ redirect_url: redirectPath })}`}
				className="text-center text-sm text-accent"
			>
				Create an account
			</Link>
		</form>
	);
};
