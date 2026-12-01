import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/account/api-keys')({
	beforeLoad: ({ location }) => {
		throw redirect({ href: '/uploads?settings=api-keys', replace: true });
	}
});
