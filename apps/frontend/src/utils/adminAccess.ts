import { type AdminSection, adminSections } from '@/utils/adminSettings';
import type { components } from '@/utils/openapiSchema';

export type Viewer = {
	uuid: string;
	username: string;
	impersonating: boolean;
	hasAdminSession: boolean;
	isAdmin?: boolean;
	permissions: components['schemas']['Permissions'];
};
export function canOpenAdminSection(viewer: Viewer | null, section: AdminSection): boolean {
	const permissions = viewer?.permissions;
	if (!permissions) return false;
	switch (section) {
		case 'webhooks':
			return Boolean(viewer?.isAdmin && !viewer.impersonating && permissions.canManageSettings);
		case 'settings':
			return permissions.canManageSettings;
		case 'roles':
			return permissions.canManageRoles;
		case 'audits':
		case 'impersonation':
			return permissions.canManageUsers;
		case 'statistics':
			return permissions.canManageFiles;
	}
}
export function canOpenAdminPage(viewer: Viewer | null, path: string): boolean {
	if (path === '/admin/settings') return adminSections.some(section => canOpenAdminSection(viewer, section));
	if (path === '/admin/users') return Boolean(viewer?.permissions.canManageUsers);
	if (path === '/admin/files' || path === '/admin/quarantine') return Boolean(viewer?.permissions.canManageFiles);
	if (path === '/admin/bans') return Boolean(viewer?.permissions.canManageIPBans);
	return false;
}

export function canVisitAdminRoute(viewer: Viewer | null, pathname: string): boolean {
	const segment = pathname.toLowerCase().split('/')[2];
	if (segment === 'roles' || segment === 'audits' || segment === 'statistics')
		return canOpenAdminSection(viewer, segment);
	if (segment === 'invites') return canOpenAdminPage(viewer, '/admin/users');
	return canOpenAdminPage(viewer, `/admin/${segment}`);
}

export function isAdminRoute(pathname: string): boolean {
	return pathname.toLowerCase().split('/')[1] === 'admin';
}
