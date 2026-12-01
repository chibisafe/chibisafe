import { countResultsSchema } from '@/schemas/common.ts';
import { userReferenceSchema } from '@/schemas/entities.ts';
import { paginationQuerySchema } from '@/schemas/query.ts';
import { dateTimeSchema, strictObject, z } from '@/schemas/zod.ts';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '@/util/auditActions.ts';

export const auditLogActionSchema = z.enum(AUDIT_ACTIONS).meta({ description: 'Audit log action' });

export const auditLogTargetTypeSchema = z.enum(AUDIT_TARGET_TYPES).meta({
	description: 'Audit log target type',
});

export const auditLogGetQuerySchema = paginationQuerySchema.extend({
	action: auditLogActionSchema.optional(),
	actorUuid: z.string().optional(),
	targetType: auditLogTargetTypeSchema.optional(),
	dateFrom: dateTimeSchema.optional(),
	dateTo: dateTimeSchema.optional(),
});

export const auditLogSchema = strictObject({
	uuid: z.string(),
	action: auditLogActionSchema,
	authMethod: z.enum(['anonymous', 'api_key', 'session', 'oauth', 'system']),
	actorUser: userReferenceSchema.nullable(),
	actorApiKey: strictObject({
		id: z.string(),
		name: z.string().nullable(),
	}).nullable(),
	targetType: auditLogTargetTypeSchema.nullable(),
	targetUuid: z.string().nullable(),
	metadata: z.record(z.string(), z.unknown()).nullable(),
	requestIp: z.string().nullable(),
	userAgent: z.string().nullable(),
	createdAt: dateTimeSchema,
}).meta({
	id: 'AuditLog',
	description: 'Audit log entry',
});

export const auditLogsGetResponseSchema = countResultsSchema(auditLogSchema, 'Audit log entries').meta({
	id: 'AuditLogsResponse',
	description: 'Paginated audit logs response',
});
