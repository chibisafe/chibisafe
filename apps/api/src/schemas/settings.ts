import { availableParallelism } from 'node:os';
import { strictObject, z } from '@/schemas/zod.ts';
import { MIN_IDENTIFIER_LENGTH } from '@/util/generateIdentifier.ts';

const stringSettingSchema = strictObject({
	type: z.literal('string'),
	value: z.string(),
	public: z.boolean(),
});

const arraySettingSchema = strictObject({
	type: z.literal('array'),
	value: z.array(z.string()),
	public: z.boolean(),
});

const booleanSettingSchema = strictObject({
	type: z.literal('boolean'),
	value: z.boolean(),
	public: z.boolean(),
});

const numberSettingSchema = strictObject({
	type: z.literal('number'),
	value: z.number(),
	public: z.boolean(),
});

const stringSettingPatchSchema = strictObject({
	value: z.string(),
});

const arraySettingPatchSchema = strictObject({
	value: z.array(z.string()),
});

const booleanSettingPatchSchema = strictObject({
	value: z.boolean(),
});

const numberSettingPatchSchema = (value: z.ZodNumber) => strictObject({ value });
const positiveIntegerSettingPatchSchema = numberSettingPatchSchema(z.number().int().positive());
const identifierLengthSettingPatchSchema = numberSettingPatchSchema(
	z.number().int().min(MIN_IDENTIFIER_LENGTH).max(64),
);
const masonryColumnCountSchema = z.number().int().min(1).max(12);

export const DEFAULT_SETTINGS = {
	siteName: { type: 'string', value: 'change me', public: true },
	siteUrl: { type: 'string', value: 'http://localhost:3001', public: true },
	useMinimalHomepage: { type: 'boolean', value: false, public: true },
	masonryColumnCount: { type: 'number', value: 4, public: true },
	registrationEnabled: { type: 'boolean', value: false, public: true },
	anonymousUploadsEnabled: { type: 'boolean', value: false, public: true },
	defaultUserStorageQuota: { type: 'number', value: 1 * 1_024 * 1_024 * 1_024, public: false },
	thumbnailGenerationEnabled: { type: 'boolean', value: true, public: false },
	secret: { type: 'string', value: '', public: false },
	uploadMaxSize: { type: 'number', value: 1 * 1_024 * 1_024 * 1_024, public: true },
	uploadDisallowedFileExtensions: { type: 'array', value: [], public: true },
	uploadDisallowNoFileExtension: { type: 'boolean', value: true, public: true },
	zippingEnabled: { type: 'boolean', value: true, public: true },
	publicZipDownloadsEnabled: { type: 'boolean', value: false, public: true },
	fileIdentifierLength: { type: 'number', value: 26, public: false },
	folderIdentifierLength: { type: 'number', value: 26, public: false },
	postProcessingConcurrency: {
		type: 'number',
		value: Math.max(1, Math.floor(availableParallelism() / 2)),
		public: false,
	},
} as const;

export type SettingKey = keyof typeof DEFAULT_SETTINGS;
export type SettingsRecord = typeof DEFAULT_SETTINGS;
export type MutableSettingsRecord = {
	[Key in SettingKey]: {
		type: SettingsRecord[Key]['type'];
		value: SettingsRecord[Key]['value'];
		public: SettingsRecord[Key]['public'];
	};
};

export const allSettingsSchema = strictObject({
	siteName: stringSettingSchema,
	siteUrl: stringSettingSchema,
	useMinimalHomepage: booleanSettingSchema,
	masonryColumnCount: numberSettingSchema.extend({ value: masonryColumnCountSchema }),
	registrationEnabled: booleanSettingSchema,
	anonymousUploadsEnabled: booleanSettingSchema,
	defaultUserStorageQuota: numberSettingSchema,
	thumbnailGenerationEnabled: booleanSettingSchema,
	secret: stringSettingSchema,
	uploadMaxSize: numberSettingSchema,
	uploadDisallowedFileExtensions: arraySettingSchema,
	uploadDisallowNoFileExtension: booleanSettingSchema,
	zippingEnabled: booleanSettingSchema,
	publicZipDownloadsEnabled: booleanSettingSchema,
	fileIdentifierLength: numberSettingSchema,
	folderIdentifierLength: numberSettingSchema,
	postProcessingConcurrency: numberSettingSchema,
}).meta({
	id: 'Settings',
	description: 'Settings object',
});

export const settingsPatchBodySchema = strictObject({
	siteName: stringSettingPatchSchema.optional(),
	siteUrl: stringSettingPatchSchema.optional(),
	useMinimalHomepage: booleanSettingPatchSchema.optional(),
	masonryColumnCount: numberSettingPatchSchema(masonryColumnCountSchema).optional(),
	registrationEnabled: booleanSettingPatchSchema.optional(),
	anonymousUploadsEnabled: booleanSettingPatchSchema.optional(),
	defaultUserStorageQuota: numberSettingPatchSchema(z.number().int().min(-1)).optional(),
	thumbnailGenerationEnabled: booleanSettingPatchSchema.optional(),
	secret: stringSettingPatchSchema.optional(),
	uploadMaxSize: positiveIntegerSettingPatchSchema.optional(),
	uploadDisallowedFileExtensions: arraySettingPatchSchema.optional(),
	uploadDisallowNoFileExtension: booleanSettingPatchSchema.optional(),
	zippingEnabled: booleanSettingPatchSchema.optional(),
	publicZipDownloadsEnabled: booleanSettingPatchSchema.optional(),
	fileIdentifierLength: identifierLengthSettingPatchSchema.optional(),
	folderIdentifierLength: identifierLengthSettingPatchSchema.optional(),
	postProcessingConcurrency: numberSettingPatchSchema(z.number().int().min(1).max(64)).optional(),
}).meta({
	description: 'Body for patching settings',
});

export const publicSettingsSchema = allSettingsSchema
	.pick({
		siteName: true,
		siteUrl: true,
		useMinimalHomepage: true,
		masonryColumnCount: true,
		registrationEnabled: true,
		anonymousUploadsEnabled: true,
		uploadMaxSize: true,
		uploadDisallowedFileExtensions: true,
		uploadDisallowNoFileExtension: true,
		zippingEnabled: true,
		publicZipDownloadsEnabled: true,
	})
	.meta({
		id: 'PublicSettings',
		description: 'Public settings object',
	});

export const settingsGetResponseSchema = z.union([allSettingsSchema, publicSettingsSchema]).meta({
	description: 'Response for getting settings',
});

export const cloneDefaultSettings = (): MutableSettingsRecord =>
	structuredClone(DEFAULT_SETTINGS) as MutableSettingsRecord;

export const applySettingsDefaults = (
	values: Partial<Record<SettingKey, unknown>>,
): z.infer<typeof allSettingsSchema> => {
	const mergedSettings = cloneDefaultSettings() as Record<
		SettingKey,
		{ type: string; value: unknown; public: boolean }
	>;

	for (const [key, value] of Object.entries(values)) {
		if (!(key in mergedSettings) || !value || typeof value !== 'object') {
			continue;
		}

		const settingKey = key as SettingKey;
		mergedSettings[settingKey] = {
			...mergedSettings[settingKey],
			...(value as Partial<{ type: string; value: unknown; public: boolean }>),
		};
	}

	for (const key of ['folderIdentifierLength', 'fileIdentifierLength'] as const) {
		if (typeof mergedSettings[key].value === 'number')
			mergedSettings[key].value = Math.max(MIN_IDENTIFIER_LENGTH, mergedSettings[key].value);
	}
	return allSettingsSchema.parse(mergedSettings);
};
