import { requireSuccess } from '@/utils/account';
import type { components, paths } from '@/utils/openapiSchema';
import type { Client } from 'openapi-fetch';

type Permissions = components['schemas']['Permissions'];

export function permissionsCover(actor: Permissions, target: Permissions): boolean {
	return Object.entries(target).every(([permission, enabled]) => !enabled || actor[permission as keyof Permissions]);
}

/** Preflight only: backend enforcement is still required for direct API calls and role-change races. */
export async function assertImpersonationTarget(
	client: Client<paths>,
	actor: Permissions,
	userUuid: string
): Promise<void> {
	const target = requireSuccess(await client.GET('/api/v1/users/{uuid}', { params: { path: { uuid: userUuid } } }));
	if (target.banned) throw new Error('Disabled users cannot be impersonated.');
	if (!actor.canManageRoles)
		throw new Error('Impersonation requires role management permission to verify the user’s access.');
	if (!target.roles.length) throw new Error('Unable to verify this user’s permissions.');
	const roles = await Promise.all(
		target.roles.map(async role =>
			requireSuccess(await client.GET('/api/v1/roles/{uuid}', { params: { path: { uuid: role.uuid } } }))
		)
	);
	if (roles.some(role => !permissionsCover(actor, role.permissions)))
		throw new Error('You cannot impersonate a user with permissions your account does not have.');
}
