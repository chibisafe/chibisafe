'use client';

import { logout } from '@/actions/logout';
import { Link } from '@/components/Link';
import { Button } from '@/components/ui/Button';
import { useActionState } from 'react';

export const AuthButton = ({ username }: { readonly username: string | null }) => {
	const [state, formAction, isPending] = useActionState(logout, { error: null });

	if (!username) {
		return <Link href="/auth/login">login</Link>;
	}

	return (
		<div className="flex items-center gap-3">
			<Link href="/account">{username}</Link>
			<form action={formAction}>
				<Button
					type="submit"
					variant="unset"
					className="text-default hover:text-highlight"
					isDisabled={isPending}
				>
					{isPending ? 'logging out...' : 'logout'}
				</Button>
			</form>
			{state.error ? (
				<span role="alert" className="text-sm text-red-600">
					{state.error}
				</span>
			) : null}
		</div>
	);
};
