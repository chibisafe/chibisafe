import { z } from 'zod/v4';
import { db } from '@/db/db.ts';
import {
	type UploadStorageConfiguration,
	uploadStorageConfigurationSchema,
	uploadStorageModeSchema,
	type uploadStoragePatchSchema,
} from '@/schemas/uploadStorage.ts';

const storageSetting = 'uploadStorage';
const storedSchema = z.object({ value: uploadStorageConfigurationSchema });
const s3Defaults = {
	region: 'us-east-1',
	endpoint: null,
	forcePathStyle: false,
	prefix: '',
	credentials: null,
	storeThumbnails: false,
};

let selectSetting: ReturnType<typeof prepareSettingRead> | undefined;
let cached: { row: unknown; configuration: UploadStorageConfiguration; source: 'environment' | 'api' } | undefined;
let pendingS3Uploads = 0;

function prepareSettingRead() {
	return db.$client.prepare('SELECT value FROM settings WHERE key = ?').pluck();
}

function environmentConfiguration() {
	const mode = uploadStorageModeSchema.default('local').parse(process.env.UPLOAD_STORAGE);
	const bucket = process.env.S3_BUCKET;
	const endpoint = process.env.S3_ENDPOINT;
	return uploadStorageConfigurationSchema.parse({
		mode,
		s3: bucket
			? {
					...s3Defaults,
					bucket,
					region: process.env.AWS_REGION ?? s3Defaults.region,
					endpoint: endpoint?.length ? endpoint : null,
					forcePathStyle: z.enum(['true', 'false']).default('false').parse(process.env.S3_FORCE_PATH_STYLE) === 'true',
					storeThumbnails: z
						.stringbool({ truthy: ['true'], falsy: ['false'] })
						.default(false)
						.parse(process.env.S3_STORE_THUMBNAILS),
					prefix: (process.env.S3_PREFIX ?? '').replaceAll(/^\/+|\/+$/g, ''),
				}
			: null,
	});
}

export function getUploadStorageSettings() {
	selectSetting ??= prepareSettingRead();
	const row = selectSetting.get(storageSetting);
	if (cached && cached.row === row) return cached;
	if (typeof row === 'string') {
		cached = { row, configuration: storedSchema.parse(JSON.parse(row)).value, source: 'api' };
	} else {
		cached = { row, configuration: environmentConfiguration(), source: 'environment' };
	}
	return cached;
}

export function reserveStoredPath(uuid: string, filename: string) {
	const { configuration } = getUploadStorageSettings();
	const isS3 = configuration.mode === 's3';
	if (isS3) pendingS3Uploads++;
	const prefix = configuration.s3?.prefix;
	return {
		path: isS3 ? `s3/${prefix ? `${prefix}/` : ''}${uuid}/${filename}` : `uploads/${filename}`,
		[Symbol.dispose]() {
			if (isS3) pendingS3Uploads--;
		},
	};
}

function endpointAddress(endpoint: string | null | undefined) {
	return endpoint ? new URL(endpoint).href.replace(/\/$/, '') : null;
}

export function patchUploadStorageSettings(patch: z.output<typeof uploadStoragePatchSchema>) {
	return db.transaction(
		() => {
			const { configuration: current } = getUploadStorageSettings();
			const s3 = patch.s3 === null ? null : patch.s3 ? { ...(current.s3 ?? s3Defaults), ...patch.s3 } : current.s3;
			const result = uploadStorageConfigurationSchema.safeParse({ mode: patch.mode ?? current.mode, s3 });
			if (!result.success)
				return { status: 400, message: 'Configure an S3 bucket before enabling S3 uploads.' } as const;
			const next = result.data;
			const nextEndpoint = endpointAddress(next.s3?.endpoint);
			const currentEndpoint = endpointAddress(current.s3?.endpoint);
			if (next.s3?.bucket !== current.s3?.bucket || nextEndpoint !== currentEndpoint) {
				const inUse = db.$client
					.prepare(`
				SELECT 1 FROM files WHERE path GLOB 's3/*'
				UNION ALL SELECT 1 FROM file_metadata WHERE s3_thumbnail_base IS NOT NULL
				UNION ALL SELECT 1 FROM media_cleanup WHERE path GLOB 's3/*'
				UNION ALL SELECT 1 FROM upload_sessions WHERE s3_path IS NOT NULL
				LIMIT 1
			`)
					.get();
				if (pendingS3Uploads > 0 || inUse) {
					return { status: 409, message: 'The current S3 bucket and endpoint are still in use.' } as const;
				}
			}
			if (nextEndpoint && !next.s3?.credentials && nextEndpoint !== endpointAddress(process.env.S3_ENDPOINT)) {
				return { status: 400, message: 'Provide S3 credentials for a custom endpoint.' } as const;
			}
			if (
				next.s3 &&
				nextEndpoint !== currentEndpoint &&
				current.s3?.credentials &&
				patch.s3?.credentials === undefined
			) {
				return { status: 400, message: 'Replace or clear saved S3 credentials when changing endpoints.' } as const;
			}
			// Use the SQLite client here so development SQL logging cannot print credential values.
			db.$client
				.prepare(`
			INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
			ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
		`)
				.run(storageSetting, JSON.stringify({ type: 'object', value: next }), Date.now());
			return {
				status: 204,
				mode: next.mode,
				bucket: next.s3?.bucket ?? null,
				storeThumbnails: next.s3?.storeThumbnails ?? false,
				credentialsUpdated:
					patch.s3?.credentials !== undefined || (patch.s3 === null && Boolean(current.s3?.credentials)),
			} as const;
		},
		{ behavior: 'immediate' },
	);
}
