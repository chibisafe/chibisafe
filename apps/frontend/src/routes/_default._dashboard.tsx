import { AdminSettingsDialog } from '@/components/admin/AdminSettingsDialog';
import { ImpersonationBanner } from '@/components/admin/ImpersonationSettings';
import { type SettingsSection, parseSettingsSection } from '@/utils/account';
import { canVisitAdminRoute, isAdminRoute } from '@/utils/adminAccess';
import { type AdminSection, parseAdminSection } from '@/utils/adminSettings';
import { loginRedirectHref } from '@/utils/auth';
import { Outlet, createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard')({
	validateSearch: (search: Record<string, unknown>): { settings?: SettingsSection; admin?: AdminSection } => ({
		settings: parseSettingsSection(search.settings) ?? (search.admin === 'statistics' ? 'statistics' : undefined),
		admin: parseAdminSection(search.admin)
	}),
	beforeLoad: ({ location, context }) => {
		if (!context.viewer) throw redirect({ href: loginRedirectHref(location.href), replace: true });
		if (isAdminRoute(location.pathname) && !canVisitAdminRoute(context.viewer, location.pathname))
			throw redirect({ href: '/uploads', replace: true });
	},
	component: DashboardLayout
});

function DashboardLayout() {
	return (
		<>
			<AdminSettingsDialog />
			<ImpersonationBanner />
			<Outlet />
		</>
	);
}
