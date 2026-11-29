import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/admin/roles')({
	beforeLoad: () => {
		throw redirect({ href: '/uploads?admin=roles', replace: true });
	}
});
