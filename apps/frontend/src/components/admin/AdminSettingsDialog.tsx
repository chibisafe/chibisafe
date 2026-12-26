import { AuditSettings } from '@/components/admin/AuditSettings';
import { BrandingImageSettings } from '@/components/admin/BrandingImageSettings';
import { ImpersonationSettings } from '@/components/admin/ImpersonationSettings';
import { WebhookSettings } from '@/components/admin/WebhookSettings';
import { CreateRoleDialog } from '@/components/dialogs/roles/CreateRoleDialog';
import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { SettingsTabPanel } from '@/components/settings/SettingsTabPanel';
import { StatisticsSettings } from '@/components/settings/StatisticsSettings';
import { RolesTable } from '@/components/tables/RolesTable';
import { SettingsForm } from '@/components/tables/SettingsForm';
import { Button } from '@/components/ui/Button';
import { ModalContent } from '@/components/ui/Modal';
import { useSiteName } from '@/hooks/useSiteName';
import { useViewer } from '@/hooks/useViewer';
import { openAPIClient } from '@/lib/openAPIClient';
import { adminSettingsSectionAtom } from '@/store/adminSettings';
import { requireSuccess } from '@/utils/account';
import { canOpenAdminSection } from '@/utils/adminAccess';
import { usersQueryOptions } from '@/utils/adminNavigationQueries';
import { type AdminSection, parseAdminSection } from '@/utils/adminSettings';
import { roleMembers } from '@/utils/adminUsers';
import { instanceSettingsQueryOptions } from '@/utils/instanceSettingsQuery';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useAtom } from 'jotai';
import { ChartColumnIcon, HistoryIcon, SettingsIcon, ShieldIcon, UserRoundCogIcon, WebhookIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Tab, TabList, Tabs } from 'react-aria-components';
import { useMediaQuery } from 'usehooks-ts';

const adminSettingsSections = (siteName: string) =>
	[
		{ id: 'settings', label: 'Settings', description: `Configure ${siteName}.`, icon: SettingsIcon },
		{
			id: 'webhooks',
			label: 'Notifications',
			description: 'Send instance notifications to external services.',
			icon: WebhookIcon
		},
		{ id: 'roles', label: 'Roles', description: 'Manage permissions and storage quotas.', icon: ShieldIcon },
		{
			id: 'audits',
			label: 'Audit log',
			description: 'Account, access, and instance activity. All times are UTC.',
			icon: HistoryIcon
		},
		{
			id: 'statistics',
			label: 'Statistics',
			description: 'Files across this instance, including anonymous and quarantined uploads.',
			icon: ChartColumnIcon
		},
		{
			id: 'impersonation',
			label: 'Impersonation',
			description: 'Use a user’s account to investigate their experience.',
			icon: UserRoundCogIcon
		}
	] as const;

export function AdminSettingsDialog() {
	const location = useLocation();
	// Keep the URL entry point and pathname in sync while route data is loading.
	const admin = parseAdminSection(location.search.admin);
	const [selectedSection, setSelectedSection] = useAtom(adminSettingsSectionAtom);
	const viewer = useViewer();
	const sections = adminSettingsSections(useSiteName());
	const visibleSections = sections.filter(section => canOpenAdminSection(viewer, section.id));
	const navigate = useNavigate();
	const desktop = useMediaQuery('(min-width: 640px)', { initializeWithValue: false });
	const previousPath = useRef(location.pathname);
	useEffect(() => {
		// URL parameters are entry points; everyday dialog controls stay local.
		if (admin) setSelectedSection(admin);
		else if (previousPath.current !== location.pathname) setSelectedSection(null);
		previousPath.current = location.pathname;
	}, [admin, location.pathname, setSelectedSection]);
	function change(section?: AdminSection) {
		setSelectedSection(section ?? null);
		if (!section && admin) {
			const search = new URLSearchParams(location.searchStr);
			search.delete('admin');
			void navigate({
				href: `${location.pathname}${search.size ? `?${search}` : ''}${location.hash ? `#${location.hash}` : ''}`,
				replace: true
			});
		}
	}
	const allowed = selectedSection !== null && canOpenAdminSection(viewer, selectedSection);

	return (
		<ModalContent
			aria-label="Administration"
			size="5xl"
			isOpen={allowed}
			onOpenChange={open => {
				if (!open) change();
			}}
			classNames={{ content: 'overflow-hidden' }}
		>
			{allowed && (
				<Tabs
					selectedKey={selectedSection ?? visibleSections[0]?.id ?? 'settings'}
					onSelectionChange={key => {
						const section = visibleSections.find(section => section.id === key);
						if (section) change(section.id);
					}}
					orientation={desktop ? 'vertical' : 'horizontal'}
					className="flex h-[min(720px,85dvh)] min-h-0 flex-col sm:flex-row"
				>
					<div className="flex shrink-0 flex-col bg-background/60 sm:w-48 sm:border-r sm:border-white/7">
						<h2 className="px-5 py-5 text-sm font-semibold text-highlight">Administration</h2>
						<TabList
							aria-label="Administration sections"
							className="flex gap-1 overflow-x-auto px-3 pb-3 sm:flex-col"
						>
							{visibleSections.map(({ id, label, icon: Icon }) => (
								<Tab
									key={id}
									id={id}
									className="flex min-h-11 shrink-0 cursor-pointer items-center gap-3 rounded-md px-3 text-sm text-default outline-none transition-colors hover:bg-white/5 hover:text-highlight selected:bg-accent/12 selected:text-accent focus-visible:ring-2 focus-visible:ring-accent"
								>
									<Icon aria-hidden className="size-[18px] shrink-0" strokeWidth={1.6} />
									{label}
								</Tab>
							))}
						</TabList>
					</div>
					{visibleSections.map(({ id, label, description }) => (
						<SettingsTabPanel key={id} id={id} className="p-6 sm:p-8">
							<header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-white/7 pb-6 pr-5">
								<div className="min-w-0 flex-1">
									<h3 className="text-balance text-2xl font-semibold tracking-tight text-highlight">
										{label}
									</h3>
									<p className="mt-2 text-pretty wrap-anywhere text-sm text-muted-foreground">
										{description}
									</p>
								</div>
								{id === 'roles' && <CreateRoleDialog />}
							</header>
							{id === 'settings' && <InstanceSettings />}
							{id === 'webhooks' && <WebhookSettings />}
							{id === 'roles' && <RoleSettings />}
							{id === 'audits' && <AuditSettings />}
							{id === 'statistics' && <StatisticsSettings scope="instance" />}
							{id === 'impersonation' && <ImpersonationSettings />}
						</SettingsTabPanel>
					))}
				</Tabs>
			)}
		</ModalContent>
	);
}

function InstanceSettings() {
	const query = useQuery(instanceSettingsQueryOptions(useViewer()));
	return (
		<AccountFeedback
			pending={query.isPending}
			error={query.error}
			onRetry={() => void query.refetch()}
			loadingLabel="Loading settings"
		>
			<BrandingImageSettings image="logo" />
			<BrandingImageSettings image="background" />
			<SettingsForm data={query.data} />
		</AccountFeedback>
	);
}
function RoleSettings() {
	const viewer = useViewer();
	const canReadMembers = Boolean(viewer?.permissions.canManageUsers);
	const members = useQuery({
		...usersQueryOptions(viewer!.uuid),
		enabled: canReadMembers,
		retry: false,
		select: data => roleMembers(data.results)
	});
	const query = useQuery({
		queryKey: ['admin', 'roles'],
		retry: false,
		queryFn: async ({ signal }) => requireSuccess(await openAPIClient.GET('/api/v1/roles', { signal }))
	});
	return (
		<AccountFeedback
			pending={query.isPending}
			error={query.error}
			onRetry={() => void query.refetch()}
			loadingLabel="Loading roles"
		>
			<div className="space-y-5">
				{!canReadMembers ? (
					<p className="text-pretty text-xs text-muted-foreground">
						Member counts require permission to manage users.
					</p>
				) : members.isError ? (
					<div className="flex flex-wrap items-center justify-between gap-3">
						<p role="alert" className="text-xs text-base-sunset-400">
							Could not load member counts: {members.error.message}
						</p>
						<Button onPress={() => void members.refetch()}>Retry member counts</Button>
					</div>
				) : (
					<p className="text-xs text-muted-foreground">Member totals include disabled accounts.</p>
				)}
				<div className="min-w-0">
					<RolesTable
						data={query.data}
						members={canReadMembers && !members.isError ? members.data : undefined}
						membersPending={canReadMembers && members.isPending}
					/>
				</div>
			</div>
		</AccountFeedback>
	);
}
