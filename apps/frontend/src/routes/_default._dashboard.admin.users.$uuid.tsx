import { PageHeader } from '@/components/PageHeader';
import { UserOverview } from '@/components/admin/UserOverview';
import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { Link } from '@/components/ui/Link';
import { accountError } from '@/utils/account';
import { userQueryOptions } from '@/utils/adminNavigationQueries';
import { prepareRouteQuery } from '@/utils/navigationQueries';
import { type ErrorComponentProps, createFileRoute, useRouter } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/admin/users/$uuid')({
	loader: ({ context, params, location }) =>
		prepareRouteQuery(context.queryClient, userQueryOptions(context.viewer!.uuid, params.uuid), location.href),
	head: ({ match }) => ({ meta: [{ title: `User overview | ${match.context.siteSettings.siteName}` }] }),
	component: Page,
	errorComponent: UserOverviewError
});

function UserOverviewError({ error }: ErrorComponentProps) {
	const router = useRouter();
	return (
		<>
			<Link href="/admin/users" className="inline-flex min-h-11 items-center text-sm">
				All users
			</Link>
			<PageHeader label="Users" title="User unavailable" />
			<AccountFeedback
				pending={false}
				error={new Error(accountError(error))}
				onRetry={() => void router.invalidate()}
			>
				{null}
			</AccountFeedback>
		</>
	);
}

function Page() {
	const { uuid } = Route.useParams();
	return <UserOverview key={uuid} uuid={uuid} />;
}
