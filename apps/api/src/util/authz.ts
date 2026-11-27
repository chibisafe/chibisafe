import { eq, sql } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { roles, rolesToUsers } from '@/db/schema/roles.ts';
import { EMPTY_PERMISSIONS, normalizePermissions } from '@/util/responseMappers.ts';
import { jsonUuidNameArray, rolesPermissionsSelection } from '@/util/sqlSelections.ts';

export const API_KEY_APP_SCOPE_RESOURCE = 'app';
export const APP_PERMISSION_NAMES = Object.keys(EMPTY_PERMISSIONS) as AppPermissionName[];

export type AppPermissionName = keyof typeof EMPTY_PERMISSIONS;
export type AppPermissions = typeof EMPTY_PERMISSIONS;
export type AuthMethod = 'anonymous' | 'api_key' | 'session' | 'oauth' | 'system';

type ApiKeyPermissionsRecord = Record<string, string[]>;

function isAppPermissionName(value: string): value is AppPermissionName {
	return APP_PERMISSION_NAMES.includes(value as AppPermissionName);
}

function parseApiKeyPermissionsRecord(value: unknown): ApiKeyPermissionsRecord | null {
	if (!value) {
		return null;
	}

	if (typeof value === 'string') {
		try {
			const parsedValue = JSON.parse(value) as unknown;
			return parseApiKeyPermissionsRecord(parsedValue);
		} catch {
			return {};
		}
	}

	if (typeof value !== 'object' || Array.isArray(value)) {
		return {};
	}

	return Object.fromEntries(
		Object.entries(value).map(([key, permissions]) => [
			key,
			Array.isArray(permissions)
				? permissions.filter((permission): permission is string => typeof permission === 'string')
				: [],
		]),
	);
}

export function extractApiKeyScope(value: unknown) {
	const permissionsRecord = parseApiKeyPermissionsRecord(value);

	if (permissionsRecord === null) {
		return null;
	}

	return Array.from(
		new Set(
			(permissionsRecord[API_KEY_APP_SCOPE_RESOURCE] ?? []).filter((permission) => isAppPermissionName(permission)),
		),
	);
}

export function toApiKeyPermissions(scope: readonly AppPermissionName[] | null | undefined) {
	if (!scope) {
		return undefined;
	}

	const normalizedScope = Array.from(new Set(scope.filter((permission) => isAppPermissionName(permission))));

	return {
		[API_KEY_APP_SCOPE_RESOURCE]: normalizedScope,
	};
}

export function applyApiKeyScope(permissions: AppPermissions, scope: readonly AppPermissionName[] | null) {
	if (scope === null) {
		return permissions;
	}

	return APP_PERMISSION_NAMES.reduce<AppPermissions>(
		(accumulator, permission) => ({
			...accumulator,
			[permission]: scope.includes(permission) ? permissions[permission] : false,
		}),
		EMPTY_PERMISSIONS,
	);
}

export function getUserAuthorization(userId: number) {
	const authorization = db
		.select({
			roles: jsonUuidNameArray(roles.uuid, roles.name),
			storageQuota:
				sql<number>`CASE WHEN MIN(${roles.storage_quota}) < 0 THEN -1 ELSE COALESCE(MAX(${roles.storage_quota}), 0) END`.as(
					'storage_quota',
				),
			permissions: rolesPermissionsSelection(),
		})
		.from(rolesToUsers)
		.innerJoin(roles, eq(rolesToUsers.role_id, roles.id))
		.where(eq(rolesToUsers.user_id, userId))
		.groupBy(rolesToUsers.user_id)
		.get();

	return {
		roles: authorization?.roles ?? [],
		storageQuota: authorization?.storageQuota ?? 0,
		permissions: authorization ? normalizePermissions(authorization.permissions) : EMPTY_PERMISSIONS,
	};
}

export function getApiKeyHeader(headers: Record<string, string | string[] | undefined>) {
	const apiKeyHeader = headers['x-api-key'];

	if (Array.isArray(apiKeyHeader)) {
		return apiKeyHeader[0];
	}

	return apiKeyHeader;
}

export function canImpersonate(actorId: number, targetId: number) {
	const actor = getUserAuthorization(actorId).permissions;
	const target = getUserAuthorization(targetId).permissions;
	return actor.canManageUsers && APP_PERMISSION_NAMES.every((permission) => !target[permission] || actor[permission]);
}
