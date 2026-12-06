import { strictObject, z } from '@/schemas/zod.ts';

export const uploadStorageModeSchema = z.enum(['local', 's3']);
const keySegment = '[A-Za-z0-9_-][A-Za-z0-9_.-]*';
const prefixPattern = new RegExp(`^(?:${keySegment}(?:/${keySegment})*)?$`);
export const s3ObjectKeyPattern = new RegExp(`^(?:${keySegment}/)+[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9]+)?$`);

const endpointSchema = z.url({ protocol: /^https?$/ }).refine((value) => {
	const endpoint = URL.parse(value);
	return endpoint && !endpoint.username && !endpoint.password && !endpoint.search && !endpoint.hash;
}, 'Use an S3 endpoint URL without credentials, a query, or a fragment');
const credentialsSchema = strictObject({
	accessKeyId: z.string().trim().min(1),
	secretAccessKey: z.string().min(1),
	sessionToken: z.string().min(1).optional(),
});

const s3ConnectionSchema = strictObject({
	bucket: z.string().trim().min(1),
	region: z.string().trim().min(1),
	endpoint: endpointSchema.nullable(),
	forcePathStyle: z.boolean(),
	prefix: z.string().regex(prefixPattern, 'Invalid S3 object prefix'),
});

const s3SettingsSchema = s3ConnectionSchema.extend({
	credentials: credentialsSchema.nullable(),
	storeThumbnails: z.boolean(),
});
const s3ConfigurationSchema = s3SettingsSchema.extend({ storeThumbnails: z.boolean().default(false) });
export const uploadStorageConfigurationSchema = z.discriminatedUnion('mode', [
	strictObject({ mode: z.literal('local'), s3: s3ConfigurationSchema.nullable() }),
	strictObject({ mode: z.literal('s3'), s3: s3ConfigurationSchema }),
]);

export type UploadStorageConfiguration = z.output<typeof uploadStorageConfigurationSchema>;

export const uploadStoragePatchSchema = strictObject({
	mode: uploadStorageModeSchema.optional(),
	s3: s3SettingsSchema.partial().nullable().optional(),
});

export const uploadStorageResponseSchema = strictObject({
	mode: uploadStorageModeSchema,
	source: z.enum(['environment', 'api']),
	s3: s3ConnectionSchema.extend({ credentialSource: z.enum(['aws', 'api']), storeThumbnails: z.boolean() }).nullable(),
});
