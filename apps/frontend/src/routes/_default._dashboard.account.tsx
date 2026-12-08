import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/account')({
	beforeLoad: ({ location }) => {
		if (location.pathname !== '/account' && location.pathname !== '/account/') return;
		throw redirect({ href: '/uploads?settings=statistics', replace: true });
	}
});
