import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/admin/settings')({
	beforeLoad: () => {
		throw redirect({ href: '/uploads?admin=settings', replace: true });
	}
});
