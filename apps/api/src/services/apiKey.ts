import { createHash, randomBytes } from 'node:crypto';
import { and, count, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { apiKeys } from '@/db/schema/apiKeys.ts';
import { users } from '@/db/schema/users.ts';

const API_KEY_PREFIX = 'files';
const API_KEY_BYTES = 32;
const API_KEY_START_LENGTH = 8;

export const hashApiKey = (key: string) => createHash('sha256').update(key).digest('hex');

const generateApiKey = () => {
	const raw = randomBytes(API_KEY_BYTES).toString('hex');
	const key = `${API_KEY_PREFIX}_${raw}`;

	return {
		plainText: key,
		hashed: hashApiKey(key),
		start: key.slice(0, API_KEY_START_LENGTH),
		prefix: API_KEY_PREFIX,
	};
};

export const getApiKeyRecord = (plainTextKey: string) => {
	const hashedKey = hashApiKey(plainTextKey);

	const apiKey = db
		.select({
			id: apiKeys.id,
			uuid: apiKeys.uuid,
			user_id: apiKeys.user_id,
			name: apiKeys.name,
			permissions: apiKeys.permissions,
			metadata: apiKeys.metadata,
		})
		.from(apiKeys)
		.innerJoin(users, eq(apiKeys.user_id, users.id))
		.where(
			and(
				eq(apiKeys.key, hashedKey),
				eq(apiKeys.enabled, true),
				or(eq(users.banned, false), isNull(users.banned)),
				or(isNull(apiKeys.expires_at), gt(apiKeys.expires_at, new Date())),
			),
		)
		.get();

	if (!apiKey) {
		return null;
	}

	return {
		...apiKey,
		metadata: apiKey.metadata ? (JSON.parse(apiKey.metadata) as Record<string, unknown>) : null,
	};
};

export const listApiKeys = (userId: number, limit: number, offset: number) => {
	const total = db.select({ count: count() }).from(apiKeys).where(eq(apiKeys.user_id, userId)).get();

	const keys = db
		.select({
			id: apiKeys.id,
			uuid: apiKeys.uuid,
			name: apiKeys.name,
			start: apiKeys.start,
			prefix: apiKeys.prefix,
			enabled: apiKeys.enabled,
			expires_at: apiKeys.expires_at,
			permissions: apiKeys.permissions,
			metadata: apiKeys.metadata,
			created_at: apiKeys.created_at,
			updated_at: apiKeys.updated_at,
		})
		.from(apiKeys)
		.where(eq(apiKeys.user_id, userId))
		.orderBy(desc(apiKeys.created_at), desc(apiKeys.id))
		.limit(limit)
		.offset(offset)
		.all();

	return { total: total?.count ?? 0, apiKeys: keys };
};

export const createApiKey = (
	userId: number,
	options: {
		readonly expiresIn?: number | null;
		readonly metadata?: Record<string, unknown>;
		readonly name?: string;
		readonly permissions?: string;
	},
) => {
	const { plainText, hashed, start, prefix } = generateApiKey();
	const now = new Date();
	const expiresAt = options.expiresIn ? new Date(now.getTime() + options.expiresIn) : null;

	const apiKey = db
		.insert(apiKeys)
		.values({
			uuid: ulid(),
			user_id: userId,
			name: options.name ?? null,
			start,
			prefix,
			key: hashed,
			enabled: true,
			expires_at: expiresAt,
			permissions: options.permissions ?? null,
			metadata: options.metadata ? JSON.stringify(options.metadata) : null,
			created_at: now,
		})
		.returning({
			id: apiKeys.id,
			uuid: apiKeys.uuid,
			name: apiKeys.name,
			start: apiKeys.start,
			prefix: apiKeys.prefix,
			enabled: apiKeys.enabled,
			expires_at: apiKeys.expires_at,
			permissions: apiKeys.permissions,
			metadata: apiKeys.metadata,
			created_at: apiKeys.created_at,
			updated_at: apiKeys.updated_at,
		})
		.get();

	return { ...apiKey, plainText };
};

export const updateApiKey = (
	keyUuid: string,
	userId: number,
	updates: {
		readonly enabled?: boolean;
		readonly expiresIn?: number | null;
		readonly metadata?: Record<string, unknown>;
		readonly name?: string;
		readonly permissions?: string | null;
	},
) => {
	const setValues: Record<string, unknown> = {};

	if (updates.name !== undefined) setValues.name = updates.name;
	if (updates.enabled !== undefined) setValues.enabled = updates.enabled;
	if (updates.permissions !== undefined) setValues.permissions = updates.permissions;
	if (updates.metadata !== undefined) setValues.metadata = JSON.stringify(updates.metadata);
	if (updates.expiresIn !== undefined) {
		setValues.expires_at = updates.expiresIn ? new Date(Date.now() + updates.expiresIn) : null;
	}

	const apiKey = db
		.update(apiKeys)
		.set(setValues)
		.where(and(eq(apiKeys.uuid, keyUuid), eq(apiKeys.user_id, userId)))
		.returning({
			id: apiKeys.id,
			uuid: apiKeys.uuid,
			name: apiKeys.name,
			start: apiKeys.start,
			prefix: apiKeys.prefix,
			enabled: apiKeys.enabled,
			expires_at: apiKeys.expires_at,
			permissions: apiKeys.permissions,
			metadata: apiKeys.metadata,
			created_at: apiKeys.created_at,
			updated_at: apiKeys.updated_at,
		})
		.get();

	return apiKey;
};

export const deleteApiKey = (keyUuid: string, userId: number) =>
	db
		.delete(apiKeys)
		.where(and(eq(apiKeys.uuid, keyUuid), eq(apiKeys.user_id, userId)))
		.run();

export const getApiKeysForUsers = (userIds: readonly number[]) =>
	db
		.select({
			id: apiKeys.id,
			uuid: apiKeys.uuid,
			user_id: apiKeys.user_id,
		})
		.from(apiKeys)
		.where(userIds.length ? sql`${apiKeys.user_id} IN ${userIds}` : undefined)
		.all();

export const isApiKeyActive = (keyId: number) =>
	Boolean(
		db
			.select({ id: apiKeys.id })
			.from(apiKeys)
			.innerJoin(users, eq(apiKeys.user_id, users.id))
			.where(
				and(
					eq(apiKeys.id, keyId),
					eq(apiKeys.enabled, true),
					or(eq(users.banned, false), isNull(users.banned)),
					or(isNull(apiKeys.expires_at), gt(apiKeys.expires_at, new Date())),
				),
			)
			.get(),
	);
