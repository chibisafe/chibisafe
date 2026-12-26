import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OwnAccountRequired } from '@/components/settings/OwnAccountRequired';
import { ViewerContext } from '@/hooks/useViewer';
import { renderToStaticMarkup } from 'react-dom/server';
import { type Viewer, canOpenAdminPage, canOpenAdminSection, canVisitAdminRoute, isAdminRoute } from './adminAccess';
import { adminSections } from './adminSettings';

const user: Viewer = {
	uuid: 'user',
	username: 'User',
	impersonating: false,
	hasAdminSession: false,
	isAdmin: false,
	permissions: {
		canUploadFiles: true,
		canCreateFolders: true,
		canCreateFolderLinks: true,
		canCreateTags: true,
		canManageFiles: false,
		canManageFolders: false,
		canManageTags: false,
		canManageSettings: false,
		canManageRoles: false,
		canManageUsers: false,
		canManageIPBans: false
	}
};

test('route casing cannot skip administration authorization or change custom-role eligibility', () => {
	const userManager = { ...user, permissions: { ...user.permissions, canManageUsers: true } };
	for (const path of ['/admin/users', '/Admin/users', '/ADMIN/Users', '/Admin/bans/SomeUUID']) {
		assert.equal(isAdminRoute(path), true);
		assert.equal(canVisitAdminRoute(user, path), false);
		assert.equal(canVisitAdminRoute(null, path), false);
	}
	assert.equal(canVisitAdminRoute(userManager, '/ADMIN/Users'), true);
	assert.equal(canVisitAdminRoute(userManager, '/admin/users/example-uuid'), true);
	assert.equal(canVisitAdminRoute(user, '/admin/users/example-uuid'), false);
	assert.equal(canVisitAdminRoute(null, '/admin/users/example-uuid'), false);
	assert.equal(canVisitAdminRoute(userManager, '/Admin/roles'), false);
	assert.equal(isAdminRoute('/admin'), true);
	assert.equal(isAdminRoute('/uploads'), false);
	assert.equal(isAdminRoute('/administrator/users'), false);
});
test('ordinary and impersonated users cannot open administration pages or panels', () => {
	for (const viewer of [null, user, { ...user, impersonating: true }]) {
		for (const section of adminSections) assert.equal(canOpenAdminSection(viewer, section), false);
		for (const route of [
			'settings',
			'roles',
			'users',
			'files',
			'quarantine',
			'bans',
			'audits',
			'statistics',
			'invites'
		])
			assert.equal(canVisitAdminRoute(viewer, `/admin/${route}`), false);
	}
});
test('custom management roles only expose their relevant sections', () => {
	const moderator = { ...user, permissions: { ...user.permissions, canManageFiles: true } };
	assert.equal(canOpenAdminPage(moderator, '/admin/files'), true);
	assert.equal(canOpenAdminPage(moderator, '/admin/quarantine'), true);
	assert.equal(canOpenAdminPage(moderator, '/admin/settings'), true);
	assert.equal(canOpenAdminSection(moderator, 'settings'), false);
	assert.equal(canOpenAdminSection(moderator, 'statistics'), true);
	assert.equal(canVisitAdminRoute(moderator, '/admin/statistics'), true);
	const settingsManager = { ...user, permissions: { ...user.permissions, canManageSettings: true } };
	assert.equal(canOpenAdminSection(settingsManager, 'statistics'), false);
	assert.equal(canVisitAdminRoute(settingsManager, '/admin/statistics'), false);
	const roleManager = { ...user, permissions: { ...user.permissions, canManageRoles: true } };
	assert.equal(canOpenAdminPage(roleManager, '/admin/settings'), true);
	assert.equal(canOpenAdminSection(roleManager, 'roles'), true);
	assert.equal(canOpenAdminSection(roleManager, 'settings'), false);
	const banManager = { ...user, permissions: { ...user.permissions, canManageIPBans: true } };
	assert.equal(canVisitAdminRoute(banManager, '/admin/bans/example'), true);
});
test('restricted settings never mount their fetching or mutation children during impersonation', () => {
	let mounts = 0;
	function SensitivePanel() {
		mounts++;
		return <p>Account form</p>;
	}
	for (const feature of ['manage passkeys', 'manage API keys', 'change your password']) {
		const html = renderToStaticMarkup(
			<ViewerContext value={{ ...user, impersonating: true }}>
				<OwnAccountRequired feature={feature}>
					<SensitivePanel />
				</OwnAccountRequired>
			</ViewerContext>
		);
		assert.match(html, new RegExp(`Sign in with your own account to ${feature}`));
		assert.equal(mounts, 0);
	}
	renderToStaticMarkup(
		<ViewerContext value={user}>
			<OwnAccountRequired feature="manage passkeys">
				<SensitivePanel />
			</OwnAccountRequired>
		</ViewerContext>
	);
	assert.equal(mounts, 1);
});

test('webhooks require the built-in admin role and settings permission outside impersonation', () => {
	const admin = { ...user, isAdmin: true, permissions: { ...user.permissions, canManageSettings: true } };
	assert.equal(canOpenAdminSection(admin, 'webhooks'), true);
	for (const denied of [
		null,
		{ ...admin, isAdmin: false, hasAdminSession: true },
		{ ...admin, impersonating: true },
		{ ...admin, permissions: user.permissions }
	])
		assert.equal(canOpenAdminSection(denied, 'webhooks'), false);
});
