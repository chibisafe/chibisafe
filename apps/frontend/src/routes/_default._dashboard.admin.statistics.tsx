import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/admin/statistics')({
	beforeLoad: () => {
		throw redirect({ href: '/uploads?settings=statistics', replace: true });
	}
});
