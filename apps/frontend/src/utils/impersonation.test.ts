import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { components, paths } from '@/utils/openapiSchema';
import createClient from 'openapi-fetch';
import { assertImpersonationTarget, permissionsCover } from './impersonation';

const ordinary: components['schemas']['Permissions'] = {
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
};
const manager = { ...ordinary, canManageUsers: true, canManageRoles: true };

test('a target role union cannot grant any permission denied to the actor', async () => {
	assert.equal(permissionsCover(manager, ordinary), true);
	assert.equal(permissionsCover(manager, { ...ordinary, canManageSettings: true }), false);
	const requests: string[] = [];
	const client = createClient<paths>({
		baseUrl: 'https://backend.test',
		fetch: async request => {
			const path = new URL(request.url).pathname;
			requests.push(path);
			if (path.startsWith('/api/v1/users/'))
				return Response.json({
					uuid: 'target',
					banned: false,
					roles: [{ uuid: 'ordinary' }, { uuid: 'settings' }]
				});
			return Response.json({
				uuid: path.split('/').at(-1),
				permissions: path.endsWith('/settings') ? { ...ordinary, canManageSettings: true } : ordinary
			});
		}
	});
	await assert.rejects(
		assertImpersonationTarget(client, manager, 'target'),
		/permissions your account does not have/
	);
	assert.ok(requests.includes('/api/v1/roles/settings'));
	assert.ok(!requests.some(path => path.includes('impersonate')));
});

test('missing role visibility, role lookup failures and disabled targets fail closed', async () => {
	for (const scenario of ['no-role-management', 'missing-role', 'disabled', 'no-roles']) {
		const client = createClient<paths>({
			baseUrl: 'https://backend.test',
			fetch: async request => {
				if (new URL(request.url).pathname.startsWith('/api/v1/users/'))
					return Response.json({
						uuid: 'target',
						banned: scenario === 'disabled',
						roles: scenario === 'no-roles' ? [] : [{ uuid: 'ordinary' }]
					});
				return Response.json({ message: 'Missing role' }, { status: 404 });
			}
		});
		await assert.rejects(
			assertImpersonationTarget(
				client,
				scenario === 'no-role-management' ? { ...manager, canManageRoles: false } : manager,
				'target'
			)
		);
	}
});

test('a permitted target remains usable through the existing user and role endpoints', async () => {
	const client = createClient<paths>({
		baseUrl: 'https://backend.test',
		fetch: async request =>
			Response.json(
				new URL(request.url).pathname.startsWith('/api/v1/users/')
					? { uuid: 'target', banned: false, roles: [{ uuid: 'ordinary' }] }
					: { uuid: 'ordinary', permissions: ordinary }
			)
	});
	await assertImpersonationTarget(client, manager, 'target');
});
