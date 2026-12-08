import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { CreateInvitePopover } from '@/components/admin/CreateInvitePopover';
import { InvitesSection } from '@/components/admin/InvitesSection';
import { LibraryError } from '@/components/library/LibraryError';
import { LibrarySkeleton } from '@/components/library/LibrarySkeleton';
import { PaginationSummary } from '@/components/library/Pagination';
import { Switch } from '@/components/ui/Switch';
import { useViewer } from '@/hooks/useViewer';
import { showDisabledAccountsAtom } from '@/store/userSettings';
import { usersQueryOptions } from '@/utils/adminNavigationQueries';
import { prepareRouteQuery } from '@/utils/navigationQueries';
import { useQuery } from '@tanstack/react-query';
import { useAtom } from 'jotai';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';

import { CreateUserDialog } from '@/components/dialogs/users/createUserDialog';
import { UserTable } from '@/components/tables/UserTable';
import { Outlet, createFileRoute, redirect, useMatches } from '@tanstack/react-router';
export const Route = createFileRoute('/_default/_dashboard/admin/users')({
	validateSearch: (search: Record<string, unknown>): { section: 'users' | 'invites'; user?: string } => ({
		section: search.section === 'invites' ? 'invites' : 'users',
		user: typeof search.user === 'string' ? search.user.slice(0, 100) : undefined
	}),
	beforeLoad: ({ search, location }) => {
		if (location.pathname.replace(/\/$/, '') === '/admin/users' && search.section === 'users' && search.user)
			throw redirect({ href: `/admin/users/${encodeURIComponent(search.user)}`, replace: true });
	},
	loaderDeps: ({ search }) => ({ section: search.section }),
	loader: ({ deps, context, location }) => {
		if (location.pathname.replace(/\/$/, '') !== '/admin/users' || deps.section === 'invites') return;
		return prepareRouteQuery(context.queryClient, usersQueryOptions(context.viewer!.uuid), location.href);
	},
	head: ({ match }) => ({ meta: [{ title: `Users | ${match.context.siteSettings.siteName}` }] }),
	component: Page
});

function Page() {
	const hasDetail = useMatches({
		select: matches => matches.some(match => match.routeId === '/_default/_dashboard/admin/users/$uuid')
	});
	if (hasDetail) return <Outlet />;
	return <UsersPage />;
}

function UsersPage() {
	const { section } = Route.useSearch();
	const viewer = useViewer();
	const query = useQuery({ ...usersQueryOptions(viewer!.uuid), enabled: section === 'users' });
	const data = query.data;
	const navigate = Route.useNavigate();
	const [showDisabled, setShowDisabled] = useAtom(showDisabledAccountsAtom);
	const visibleUsers = data?.results.filter(user => showDisabled || !user.banned) ?? [];

	return (
		<>
			<PageHeader
				label="Users"
				title={section === 'invites' ? 'Invite people in' : 'Manage your users'}
				summary={
					section === 'users' ? (
						query.isPending ? (
							'Loading users…'
						) : query.isError ? (
							'Users unavailable'
						) : (
							<PaginationSummary count={visibleUsers.length} />
						)
					) : undefined
				}
				actions={section === 'invites' ? <CreateInvitePopover /> : <CreateUserDialog />}
			/>
			<Panel>
				<Tabs
					selectedKey={section}
					onSelectionChange={key =>
						void navigate({ search: { section: key === 'invites' ? 'invites' : 'users' } })
					}
				>
					<div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-white/7 pb-3">
						<TabList aria-label="User management" className="flex gap-2">
							{(['users', 'invites'] as const).map(id => (
								<Tab
									key={id}
									id={id}
									className="min-h-11 cursor-pointer rounded-md px-4 py-3 text-sm text-muted-foreground outline-none transition-colors hover:bg-white/5 selected:bg-accent/12 selected:text-accent focus-visible:ring-2 focus-visible:ring-accent"
								>
									{id === 'users' ? 'Users' : 'Invites'}
								</Tab>
							))}
						</TabList>
						{section === 'users' && (
							<Switch size="sm" isSelected={showDisabled} onChange={setShowDisabled}>
								Show disabled accounts
							</Switch>
						)}
					</div>
					<TabPanel id="users" className="space-y-5 outline-none">
						<div className="overflow-x-auto">
							<LibraryError error={query.error} retry={() => void query.refetch()} />
							{query.isPending ? (
								<LibrarySkeleton kind="files" />
							) : (
								<UserTable data={{ count: visibleUsers.length, results: visibleUsers }} />
							)}
						</div>
					</TabPanel>
					<TabPanel id="invites" className="outline-none">
						<InvitesSection />
					</TabPanel>
				</Tabs>
			</Panel>
		</>
	);
}
