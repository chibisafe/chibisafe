import { eq, sql } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { roles, rolesToUsers } from '@/db/schema/roles.ts';
import { users } from '@/db/schema/users.ts';
import { APP_PERMISSION_NAMES, type AppPermissions } from '@/util/authz.ts';

export class AdministrationError extends Error {
	public readonly statusCode = 400;
}

const access = () =>
	db
		.select({
			roles: sql<number>`COALESCE(MAX(${roles.can_manage_roles}), 0)`,
			users: sql<number>`COALESCE(MAX(${roles.can_manage_users}), 0)`,
		})
		.from(rolesToUsers)
		.innerJoin(roles, eq(roles.id, rolesToUsers.role_id))
		.innerJoin(users, eq(users.id, rolesToUsers.user_id))
		.where(sql`COALESCE(${users.banned}, 0) = 0`)
		.get()!;

// Check before and after in the same transaction so a rejected edit rolls back.
export function preserveManagementAccess(change: () => void): void {
	db.transaction(() => {
		const before = access();
		change();
		const after = access();
		if ((before.roles && !after.roles) || (before.users && !after.users)) {
			throw new AdministrationError(
				'Keep at least one active user with each existing user and role management permission.',
			);
		}
	});
}

export function validateRoleName(name: string, current?: { id: number; name: string }) {
	if (current && ['admin', 'user'].includes(current.name) && name !== current.name) {
		throw new AdministrationError('Built-in roles cannot be renamed.');
	}
	const existing = db.select({ id: roles.id }).from(roles).where(eq(roles.name, name)).get();
	if (existing && existing.id !== current?.id) throw new AdministrationError('A role with this name already exists.');
}

export class PermissionGrantError extends Error {
	public readonly statusCode = 403;
}

export function assertPermissionGrant(actor: AppPermissions, granted: Partial<AppPermissions>) {
	if (APP_PERMISSION_NAMES.some((permission) => granted[permission] && !actor[permission])) {
		throw new PermissionGrantError('You cannot grant permissions you do not have.');
	}
}
