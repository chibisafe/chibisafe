import { eq, sql } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { roles, rolesToUsers } from '@/db/schema/roles.ts';
import { users } from '@/db/schema/users.ts';
import { APP_PERMISSION_NAMES, type AppPermissions } from '@/util/authz.ts';

export class AdministrationError extends Error {
	public readonly statusCode = 400;
}

// Losing the last active holder of any of these locks the instance out of that area for good.
const MANAGEMENT_COLUMNS = [
	roles.can_manage_files,
	roles.can_manage_folders,
	roles.can_manage_tags,
	roles.can_manage_settings,
	roles.can_manage_roles,
	roles.can_manage_users,
	roles.can_manage_ip_bans,
] as const;

const access = () =>
	Object.values(
		db
			.select(
				Object.fromEntries(MANAGEMENT_COLUMNS.map((column) => [column.name, sql<number>`COALESCE(MAX(${column}), 0)`])),
			)
			.from(rolesToUsers)
			.innerJoin(roles, eq(roles.id, rolesToUsers.role_id))
			.innerJoin(users, eq(users.id, rolesToUsers.user_id))
			.where(sql`COALESCE(${users.banned}, 0) = 0`)
			.get()!,
	);

// Check before and after in the same transaction so a rejected edit rolls back.
export function preserveManagementAccess(change: () => void): void {
	db.transaction(() => {
		const before = access();
		change();
		const after = access();
		if (before.some((held, index) => held && !after[index])) {
			throw new AdministrationError('Keep at least one active user with each existing management permission.');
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

export function assertPermissionGrant(
	actor: AppPermissions,
	granted: Partial<AppPermissions>,
	message = 'You cannot grant permissions you do not have.',
) {
	if (APP_PERMISSION_NAMES.some((permission) => granted[permission] && !actor[permission])) {
		throw new PermissionGrantError(message);
	}
}

// Changing or removing access is only allowed over targets the actor fully dominates, like impersonation.
export function assertPermissionDominance(actor: AppPermissions, target: AppPermissions, kind: 'role' | 'user') {
	assertPermissionGrant(actor, target, `You cannot manage a ${kind} with permissions you do not have.`);
}
