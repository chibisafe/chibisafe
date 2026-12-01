import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/admin/invites')({
	beforeLoad: () => {
		throw redirect({ to: '/admin/users', search: { section: 'invites' }, replace: true });
	}
});
