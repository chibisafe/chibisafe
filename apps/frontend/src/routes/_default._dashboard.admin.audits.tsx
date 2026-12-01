import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/admin/audits')({
	beforeLoad: () => {
		throw redirect({ href: '/uploads?admin=audits', replace: true });
	}
});
