import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { LRUCache } from 'lru-cache';
import { createClient } from 'redis';
import { ulid } from 'ulid';
import { getDatabaseChangeToken } from '@/db/db.ts';
import { logger as appLogger } from '@/logger.ts';

type CacheAudience = 'private' | 'public';
type CacheConsistencyMode = 'best_effort' | 'strong';
type CacheLogger = {
	readonly debug: (bindings: Record<string, unknown>, message: string) => void;
};

type CacheHeaders = {
	readonly header: (name: string, value: string) => unknown;
};

type CacheReply<Value, Result> = CacheHeaders & {
	statusCode: number;
	readonly send: (payload: Value) => Result;
};

type CacheRequest = {
	readonly headers: Record<string, string | string[] | undefined>;
};

type RevisionUpdate = {
	readonly key: string;
	readonly value: string;
};

type ResponseCacheStore = {
	readonly get: (key: string) => Promise<unknown>;
	readonly set: (key: string, value: unknown, ttlSeconds: number) => Promise<void>;
};

type RevisionStore = {
	readonly getMany: (keys: readonly string[]) => Promise<ReadonlyMap<string, string>>;
	readonly setMany: (entries: readonly RevisionUpdate[]) => Promise<void>;
};

type CacheBackend = {
	readonly consistency: CacheConsistencyMode;
	readonly name: string;
	readonly responseStore: ResponseCacheStore;
	readonly revisionStore: RevisionStore;
};

type CloudflareBodyCacheBinding = {
	readonly delete?: (key: string) => Promise<void>;
	readonly get: (key: string) => Promise<string | null>;
	readonly put: (key: string, value: string, options?: { readonly expirationTtl?: number }) => Promise<void>;
};

type CloudflareRevisionCoordinator = {
	readonly getMany: (keys: readonly string[]) => Promise<Readonly<Record<string, string | null | undefined>>>;
	readonly setMany: (entries: readonly RevisionUpdate[]) => Promise<void>;
};

export type CloudflareCacheBindings = {
	readonly bodyCache: CloudflareBodyCacheBinding;
	readonly consistency?: CacheConsistencyMode;
	readonly revisions: CloudflareRevisionCoordinator;
};

type CloudflareCacheModule = {
	readonly createCloudflareCacheBindings:
		| (() => Promise<CloudflareCacheBindings> | CloudflareCacheBindings)
		| undefined;
	readonly default?:
		| (() => Promise<CloudflareCacheBindings> | CloudflareCacheBindings)
		| CloudflareCacheBindings
		| undefined;
};

const AUTHENTICATED_JSON_VARY = 'Cookie, X-API-Key, Origin';
const DEFAULT_RESPONSE_CACHE_BACKEND = process.env.API_CACHE_BACKEND ?? 'memory';
const DEFAULT_RESPONSE_CACHE_ENABLED = process.env.API_RESPONSE_CACHE_ENABLED !== 'false';
const DEFAULT_RESPONSE_CACHE_ETAG_ENABLED = process.env.API_RESPONSE_CACHE_ETAG_ENABLED !== 'false';
const DEFAULT_RESPONSE_CACHE_MAX_ENTRIES = Number(process.env.API_RESPONSE_CACHE_MAX_ENTRIES ?? '500');
const DEFAULT_RESPONSE_CACHE_MAX_BYTES = Number(process.env.API_RESPONSE_CACHE_MAX_BYTES ?? String(32 * 1_024 * 1_024));
const DEFAULT_RESPONSE_CACHE_NAMESPACE = process.env.API_RESPONSE_CACHE_NAMESPACE ?? '@files/api';
const DEFAULT_RESPONSE_CACHE_TTL_SECONDS = Number(process.env.API_RESPONSE_CACHE_TTL_SECONDS ?? '300');
const DEFAULT_RESPONSE_REPRESENTATION_VERSION = 'json-v1';

const memoryRevisionStore = new LRUCache<string, string>({ max: Math.max(1, DEFAULT_RESPONSE_CACHE_MAX_ENTRIES) });
const responseCache = new LRUCache<string, { value: unknown }>({
	max: Math.max(1, DEFAULT_RESPONSE_CACHE_MAX_ENTRIES),
	maxSize: Math.max(1, DEFAULT_RESPONSE_CACHE_MAX_BYTES),
	sizeCalculation: ({ value }) => Math.max(1, Buffer.byteLength(JSON.stringify(value) ?? '')),
	ttlAutopurge: true,
});

let backendPromise: Promise<CacheBackend> | undefined;
function createRedisConnection(url: string) {
	return createClient({ url });
}
type RedisConnection = ReturnType<typeof createRedisConnection>;
let redisClientPromise: Promise<RedisConnection> | undefined;

function cloneCachedValue<Value>(value: Value): Value {
	return structuredClone(value);
}

function createRevisionValue() {
	return ulid();
}

function normalizeCacheKeyPrefix(kind: 'response' | 'revision') {
	return `${DEFAULT_RESPONSE_CACHE_NAMESPACE}:${kind}`;
}

function parseCacheBackendName() {
	switch (DEFAULT_RESPONSE_CACHE_BACKEND) {
		case 'cloudflare':
		case 'memory':
		case 'redis':
			return DEFAULT_RESPONSE_CACHE_BACKEND;
		default:
			throw new Error(`Unsupported API cache backend "${DEFAULT_RESPONSE_CACHE_BACKEND}"`);
	}
}

function normalizeValue(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.map((item) => normalizeValue(item));
	}

	if (value && typeof value === 'object' && !(value instanceof Date)) {
		return Object.fromEntries(
			Object.entries(value)
				.sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey))
				.map(([key, nestedValue]) => [key, normalizeValue(nestedValue)]),
		);
	}

	return value;
}

function createWeakEntityTag(cacheKey: string) {
	const digest = createHash('sha1')
		.update(`${DEFAULT_RESPONSE_REPRESENTATION_VERSION}:${cacheKey}`)
		.digest('base64url');
	return `W/"${digest}"`;
}

function normalizeEntityTagValue(value: string) {
	const trimmedValue = value.trim();
	const weakValue = trimmedValue.startsWith('W/') ? trimmedValue.slice(2) : trimmedValue;
	return weakValue.replace(/^"/u, '').replace(/"$/u, '');
}

function requestMatchesEntityTag(ifNoneMatchHeader: string | string[] | undefined, entityTag: string) {
	if (!ifNoneMatchHeader) {
		return false;
	}

	const serializedHeader = Array.isArray(ifNoneMatchHeader) ? ifNoneMatchHeader.join(',') : ifNoneMatchHeader;
	if (!serializedHeader.trim()) {
		return false;
	}

	return serializedHeader.split(',').some((rawValue) => {
		const value = rawValue.trim();
		return value === '*' || normalizeEntityTagValue(value) === normalizeEntityTagValue(entityTag);
	});
}

function applyJsonCacheHeaders(reply: CacheHeaders, audience: CacheAudience) {
	reply.header(
		'Cache-Control',
		audience === 'public' ? 'public, max-age=0, must-revalidate' : 'private, max-age=0, must-revalidate',
	);

	if (audience === 'private') {
		reply.header('Vary', AUTHENTICATED_JSON_VARY);
	}
}

function createMemoryBackend(): CacheBackend {
	return {
		name: 'memory',
		consistency: 'strong',
		responseStore: {
			async get(key) {
				const cachedValue = responseCache.get(key);
				return cloneCachedValue(cachedValue?.value);
			},
			async set(key, value, ttlSeconds) {
				responseCache.set(key, value === undefined ? undefined : { value: cloneCachedValue(value) }, {
					ttl: Math.max(1, ttlSeconds) * 1_000,
				});
			},
		},
		revisionStore: {
			async getMany(keys) {
				const revisions = new Map<string, string>();
				for (const key of keys) {
					const revision = memoryRevisionStore.get(key) ?? createRevisionValue();
					memoryRevisionStore.set(key, revision);
					revisions.set(key, revision);
				}
				return revisions;
			},
			async setMany(entries) {
				for (const entry of entries) {
					memoryRevisionStore.set(entry.key, entry.value);
				}
			},
		},
	};
}

async function getRedisClient() {
	if (redisClientPromise) {
		return redisClientPromise;
	}

	const redisUrl = process.env.API_CACHE_REDIS_URL;
	if (!redisUrl) {
		throw new Error('API_CACHE_REDIS_URL is required when API_CACHE_BACKEND=redis');
	}

	const client = createRedisConnection(redisUrl);
	client.on('error', (error) => {
		appLogger.error(
			{ component: 'api_cache', err: error, event_name: 'redis.client.error' },
			'API cache Redis client failed',
		);
	});

	const connectionPromise = (async () => {
		try {
			await client.connect();
			return client;
		} catch (error) {
			redisClientPromise = undefined;
			client.destroy();
			throw error;
		}
	})();
	redisClientPromise = connectionPromise;

	return connectionPromise;
}

function getRedisResponseKey(key: string) {
	return `${normalizeCacheKeyPrefix('response')}:${key}`;
}

function getRedisRevisionKey(key: string) {
	return `${normalizeCacheKeyPrefix('revision')}:${key}`;
}

function serializeCachedValue(value: unknown) {
	return JSON.stringify(value);
}

function deserializeCachedValue(serializedValue: string) {
	return JSON.parse(serializedValue) as unknown;
}

function createRedisBackend(): CacheBackend {
	return {
		name: 'redis',
		consistency: 'strong',
		responseStore: {
			async get(key) {
				const redis = await getRedisClient();
				const serializedValue = await redis.get(getRedisResponseKey(key));
				return serializedValue === null ? undefined : deserializeCachedValue(serializedValue);
			},
			async set(key, value, ttlSeconds) {
				const redis = await getRedisClient();
				await redis.set(getRedisResponseKey(key), serializeCachedValue(value), {
					EX: Math.max(1, ttlSeconds),
				});
			},
		},
		revisionStore: {
			async getMany(keys) {
				if (!keys.length) {
					return new Map();
				}

				const redis = await getRedisClient();
				const redisKeys = keys.map((key) => getRedisRevisionKey(key));
				let values = await redis.mGet(redisKeys);
				const missingEntries = values
					.map((value, index) => (value === null ? keys[index] : null))
					.filter((value): value is string => value !== null);

				if (missingEntries.length) {
					const transaction = redis.multi();
					for (const key of missingEntries) {
						transaction.set(getRedisRevisionKey(key), createRevisionValue(), { NX: true });
					}
					await transaction.exec();
					values = await redis.mGet(redisKeys);
				}

				return new Map(
					keys.map((key, index) => {
						const value = values[index];
						if (value === null) {
							const fallbackValue = createRevisionValue();
							return [key, fallbackValue];
						}

						return [key, value];
					}),
				);
			},
			async setMany(entries) {
				if (!entries.length) {
					return;
				}

				const redis = await getRedisClient();
				const transaction = redis.multi();
				for (const entry of entries) {
					transaction.set(getRedisRevisionKey(entry.key), entry.value);
				}
				await transaction.exec();
			},
		},
	};
}

async function importCloudflareCacheModule(modulePath: string) {
	const resolvedSpecifier =
		modulePath.startsWith('.') || modulePath.startsWith('/')
			? pathToFileURL(resolve(process.cwd(), modulePath)).href
			: modulePath;

	return (await import(resolvedSpecifier)) as CloudflareCacheModule;
}

async function getCloudflareBindings() {
	const modulePath = process.env.API_CACHE_CLOUDFLARE_MODULE;
	if (!modulePath) {
		throw new Error('API_CACHE_CLOUDFLARE_MODULE is required when API_CACHE_BACKEND=cloudflare');
	}

	const importedModule = await importCloudflareCacheModule(modulePath);
	if (typeof importedModule.createCloudflareCacheBindings === 'function') {
		return importedModule.createCloudflareCacheBindings();
	}

	if (typeof importedModule.default === 'function') {
		return importedModule.default();
	}

	if (importedModule.default && typeof importedModule.default === 'object') {
		return importedModule.default;
	}

	throw new Error(
		`Cloudflare cache module "${modulePath}" must export createCloudflareCacheBindings() or a default CloudflareCacheBindings object`,
	);
}

async function createCloudflareBackend(): Promise<CacheBackend> {
	const bindings = await getCloudflareBindings();

	return {
		name: 'cloudflare',
		consistency: bindings.consistency ?? 'strong',
		responseStore: {
			async get(key) {
				const serializedValue = await bindings.bodyCache.get(getRedisResponseKey(key));
				return serializedValue === null ? undefined : deserializeCachedValue(serializedValue);
			},
			async set(key, value, ttlSeconds) {
				await bindings.bodyCache.put(getRedisResponseKey(key), serializeCachedValue(value), {
					expirationTtl: Math.max(1, ttlSeconds),
				});
			},
		},
		revisionStore: {
			async getMany(keys) {
				if (!keys.length) {
					return new Map();
				}

				const initialValues = await bindings.revisions.getMany(keys);
				const missingEntries = keys.filter((key) => !initialValues[key]);

				if (missingEntries.length) {
					await bindings.revisions.setMany(
						missingEntries.map((key) => ({
							key,
							value: createRevisionValue(),
						})),
					);
				}

				const finalValues = missingEntries.length ? await bindings.revisions.getMany(keys) : initialValues;
				return new Map(
					keys.map((key) => {
						const value = finalValues[key];
						return [key, value ?? createRevisionValue()];
					}),
				);
			},
			async setMany(entries) {
				if (!entries.length) {
					return;
				}

				await bindings.revisions.setMany(entries);
			},
		},
	};
}

async function createCacheBackend(): Promise<CacheBackend> {
	switch (parseCacheBackendName()) {
		case 'cloudflare':
			return createCloudflareBackend();
		case 'memory':
			return createMemoryBackend();
		case 'redis':
			return createRedisBackend();
	}
}

async function getCacheBackend() {
	backendPromise ??= createCacheBackend();

	return backendPromise;
}

export function isResponseCacheEnabled() {
	return DEFAULT_RESPONSE_CACHE_ENABLED;
}

export function createResponseCacheKey({
	query,
	revisions,
	scope,
	route,
}: {
	readonly query?: Record<string, unknown> | undefined;
	readonly revisions: readonly string[];
	readonly route: string;
	readonly scope: string;
}) {
	return JSON.stringify({
		scope,
		route,
		query: query ? normalizeValue(query) : null,
		revisions: normalizeValue(revisions),
		database: getDatabaseChangeToken(),
	});
}

export async function getCachedValue<Value>({
	cacheKey,
	logger,
	load,
}: {
	readonly cacheKey: string;
	readonly logger: CacheLogger;
	readonly load: () => Promise<Value> | Value;
}): Promise<Value> {
	if (!isResponseCacheEnabled()) {
		logger.debug({ component: 'api_cache', event_name: 'cache.response.bypassed' }, 'API response cache bypassed');
		return load();
	}

	const cacheBackend = await getCacheBackend();
	const cachedEntry = await cacheBackend.responseStore.get(cacheKey);
	if (cachedEntry !== undefined) {
		logger.debug({ component: 'api_cache', event_name: 'cache.response.hit' }, 'API response cache hit');
		return cachedEntry as Value;
	}

	logger.debug({ component: 'api_cache', event_name: 'cache.response.miss' }, 'API response cache miss');
	const loadedValue = await load();
	await cacheBackend.responseStore.set(cacheKey, loadedValue, DEFAULT_RESPONSE_CACHE_TTL_SECONDS);

	return loadedValue;
}

export function getViewerScope(userId: number | null | undefined) {
	return userId === null || userId === undefined ? 'anonymous' : `user:${userId}`;
}

export function getViewerRevisionKey(userId: number | null | undefined) {
	return `viewer:${getViewerScope(userId)}`;
}

export function getFilesRevisionKey(userId: number | null | undefined) {
	return `files:${getViewerScope(userId)}`;
}

export function getFoldersRevisionKey(userId: number | null | undefined) {
	return `folders:${getViewerScope(userId)}`;
}

export function getFolderRevisionKey(userId: number | null | undefined, uuid: string) {
	return `folder:${getViewerScope(userId)}:${uuid}`;
}

export function getTagsRevisionKey(userId: number | null | undefined) {
	return `tags:${getViewerScope(userId)}`;
}

export function getTagRevisionKey(userId: number | null | undefined, uuid: string) {
	return `tag:${getViewerScope(userId)}:${uuid}`;
}

export function getUsersRevisionKey() {
	return 'users';
}

export function getSettingsRevisionKey(userId: number | null | undefined) {
	return `settings:${getViewerScope(userId)}`;
}

export function getPublicFolderRevisionKey(shareIdentifier: string) {
	return `public-folder:${shareIdentifier}`;
}

export async function getRevisionToken(...keys: readonly string[]) {
	const cacheBackend = await getCacheBackend();
	const revisions = await cacheBackend.revisionStore.getMany(keys);
	return keys.map((key) => `${key}:${revisions.get(key) ?? createRevisionValue()}`);
}

export async function bumpRevision(...keys: readonly string[]) {
	if (!keys.length) {
		return;
	}

	const cacheBackend = await getCacheBackend();
	await cacheBackend.revisionStore.setMany(
		keys.map((key) => ({
			key,
			value: createRevisionValue(),
		})),
	);
}

export async function bumpViewerResources(
	userId: number | null | undefined,
	options?: { readonly settings?: boolean },
) {
	const keys = [
		getViewerRevisionKey(userId),
		getFilesRevisionKey(userId),
		getFoldersRevisionKey(userId),
		getTagsRevisionKey(userId),
		getUsersRevisionKey(),
	];

	if (options?.settings) {
		keys.push(getSettingsRevisionKey(userId));
	}

	await bumpRevision(...keys);
}

function sendNotModified<Result>(reply: CacheReply<never, Result>) {
	reply.statusCode = 304;
	// Fastify's route types require a JSON payload, but conditional 304 responses carry no body.
	return (reply as CacheReply<undefined, Result>).send(undefined);
}

export async function sendCachedJsonResponse<Value, Result>({
	audience,
	cacheKey,
	load,
	logger,
	reply,
	request,
}: {
	readonly audience: CacheAudience;
	readonly cacheKey: string;
	readonly load: () => Promise<Value> | Value;
	readonly logger: CacheLogger;
	readonly reply: CacheReply<NoInfer<Value>, Result>;
	readonly request: CacheRequest;
}) {
	applyJsonCacheHeaders(reply, audience);

	if (DEFAULT_RESPONSE_CACHE_ETAG_ENABLED) {
		const entityTag = createWeakEntityTag(cacheKey);
		reply.header('ETag', entityTag);

		if (requestMatchesEntityTag(request.headers['if-none-match'], entityTag)) {
			logger.debug({ component: 'api_cache', event_name: 'cache.validator.hit' }, 'API response cache validator hit');
			return sendNotModified(reply);
		}
	}

	const payload = await getCachedValue({
		cacheKey,
		logger,
		load,
	});

	return reply.send(payload);
}

export function sendJsonResponse<Value, Result>({
	audience,
	cacheKey,
	logger,
	payload,
	reply,
	request,
}: {
	readonly audience: CacheAudience;
	readonly cacheKey: string;
	readonly logger: CacheLogger;
	readonly payload: Value;
	readonly reply: CacheReply<NoInfer<Value>, Result>;
	readonly request: CacheRequest;
}) {
	applyJsonCacheHeaders(reply, audience);

	if (DEFAULT_RESPONSE_CACHE_ETAG_ENABLED) {
		const entityTag = createWeakEntityTag(cacheKey);
		reply.header('ETag', entityTag);

		if (requestMatchesEntityTag(request.headers['if-none-match'], entityTag)) {
			logger.debug({ component: 'api_cache', event_name: 'cache.validator.hit' }, 'API response cache validator hit');
			return sendNotModified(reply);
		}
	}

	return reply.send(payload);
}

export function applyPrivateJsonCacheHeaders(reply: CacheHeaders) {
	applyJsonCacheHeaders(reply, 'private');
}

export function applyPublicJsonCacheHeaders(reply: CacheHeaders) {
	applyJsonCacheHeaders(reply, 'public');
}

export function applyPrivateNoStoreHeaders(reply: CacheHeaders) {
	reply.header('Cache-Control', 'private, no-store');
	reply.header('Vary', AUTHENTICATED_JSON_VARY);
}
