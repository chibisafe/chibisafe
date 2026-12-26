import type { FastifyRequest } from 'fastify';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { auditLogs } from '@/db/schema/auditLogs.ts';
import { enqueueWebhook } from '@/services/webhooks.ts';
import { AUDIT_ACTIONS, type AuditAction, type AuditTargetType } from '@/util/auditActions.ts';
import type { AuthMethod } from '@/util/authz.ts';

export { AUDIT_ACTIONS };

export function redactAuditMetadata(action: string, metadata: Record<string, unknown> | null) {
	if (action === AUDIT_ACTIONS.SETTINGS_UPDATED && metadata && Object.hasOwn(metadata, 'secret'))
		return { ...metadata, secret: '[redacted]' };
	return metadata;
}

function getUserAgent(value: string | string[] | undefined) {
	if (Array.isArray(value)) {
		return value[0] ?? null;
	}

	return value ?? null;
}

export function recordAuditLog({
	action,
	actorApiKeyId,
	actorAuthMethod,
	actorUserId,
	metadata,
	requestIp,
	targetType,
	targetUuid,
	userAgent,
}: {
	readonly action: AuditAction;
	readonly actorApiKeyId?: number | null;
	readonly actorAuthMethod: AuthMethod;
	readonly actorUserId?: number | null;
	readonly metadata?: Record<string, unknown> | null;
	readonly requestIp?: string | null;
	readonly targetType?: AuditTargetType | null;
	readonly targetUuid?: string | null;
	readonly userAgent?: string | null;
}) {
	db.insert(auditLogs)
		.values({
			uuid: ulid(),
			action,
			actor_auth_method: actorAuthMethod,
			actor_user_id: actorUserId ?? null,
			actor_api_key_id: actorApiKeyId ?? null,
			target_type: targetType ?? null,
			target_uuid: targetUuid ?? null,
			metadata: metadata ? JSON.stringify(redactAuditMetadata(action, metadata)) : null,
			request_ip: requestIp ?? null,
			user_agent: userAgent ?? null,
		})
		.run();
	if (
		targetUuid &&
		(action === AUDIT_ACTIONS.USER_SIGNED_UP ||
			action === AUDIT_ACTIONS.FILE_QUARANTINED ||
			action === AUDIT_ACTIONS.FILE_DELETED)
	)
		enqueueWebhook(action, targetUuid);
}

export function recordAuditLogFromRequest(
	request: FastifyRequest,
	input: {
		readonly action: AuditAction;
		readonly metadata?: Record<string, unknown> | null;
		readonly targetType?: AuditTargetType | null;
		readonly targetUuid?: string | null;
	},
) {
	recordAuditLog({
		action: input.action,
		actorApiKeyId: request.apiKey?.id ?? null,
		actorAuthMethod: request.authMethod ?? 'anonymous',
		actorUserId: request.impersonatedBy ?? request.userId ?? null,
		metadata: request.oauth
			? { ...input.metadata, oauthConnectionId: request.oauth.id, oauthClientId: request.oauth.clientId }
			: request.impersonatedBy
				? { ...input.metadata, impersonatedUserId: request.userId }
				: (input.metadata ?? null),
		requestIp: request.ip ?? null,
		targetType: input.targetType ?? null,
		targetUuid: input.targetUuid ?? null,
		userAgent: getUserAgent(request.headers['user-agent']),
	});
}
