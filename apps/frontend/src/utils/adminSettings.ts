import type { components, paths } from '@/utils/openapiSchema';

export const adminSections = ['settings', 'webhooks', 'roles', 'audits', 'statistics', 'impersonation'] as const;
export type AdminSection = (typeof adminSections)[number];
export function parseAdminSection(value: unknown): AdminSection | undefined {
	return adminSections.find(section => section === value);
}

type Audit = components['schemas']['AuditLog'];
export const auditActions = [
	'user.banned',
	'user.unbanned',
	'user.profile_updated',
	'user.password_changed',
	'user.two_factor_enabled',
	'user.two_factor_disabled',
	'impersonation.started',
	'impersonation.stopped',
	'folder.purged',
	'ip_ban.created',
	'ip_ban.updated',
	'ip_ban.deleted',
	'ip_ban.purged',
	'file.quarantined',
	'file.restored',
	'file.deleted',
	'api_key.created',
	'api_key.deleted',
	'api_key.updated',
	'invite.created',
	'invite.deleted',
	'invite.revoked',
	'invite.updated',
	'role.created',
	'role.deleted',
	'role.updated',
	'role.permissions.updated',
	'role.storage.updated',
	'settings.updated',
	'user.created',
	'user.content.purged',
	'user.deleted',
	'user.roles.updated',
	'user.signed_up',
	'passkey.registered',
	'passkey.deleted',
	'passkey.login'
] as const satisfies readonly Audit['action'][];
export const auditTargets = [
	'folder',
	'ip_ban',
	'file',
	'api_key',
	'invite',
	'passkey',
	'role',
	'setting',
	'user'
] as const satisfies readonly NonNullable<Audit['targetType']>[];
export interface AuditFilters {
	action: Audit['action'] | '';
	targetType: NonNullable<Audit['targetType']> | '';
	actorUuid: string;
	dateFrom: string;
	dateTo: string;
}
export const emptyAuditFilters: AuditFilters = { action: '', targetType: '', actorUuid: '', dateFrom: '', dateTo: '' };
export function auditQuery(
	filters: AuditFilters,
	page: number
): NonNullable<paths['/api/v1/audit-logs']['get']['parameters']['query']> {
	const date = (value: string, end: boolean) => {
		if (!value) return undefined;
		const timestamp = `${value}T${end ? '23:59:59.999' : '00:00:00.000'}Z`;
		const parsed = new Date(timestamp);
		if (
			!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
			!Number.isFinite(parsed.getTime()) ||
			parsed.toISOString().slice(0, 10) !== value
		)
			throw new Error('Choose a valid date.');
		return timestamp;
	};
	const dateFrom = date(filters.dateFrom, false);
	const dateTo = date(filters.dateTo, true);
	if (dateFrom && dateTo && dateFrom > dateTo) throw new Error('From date must be on or before through date.');
	return {
		limit: 25,
		offset: Math.max(0, page - 1) * 25,
		action: filters.action || undefined,
		targetType: filters.targetType || undefined,
		actorUuid: filters.actorUuid.trim() || undefined,
		dateFrom,
		dateTo
	};
}
