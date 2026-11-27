import { db, getDatabaseChangeToken } from '@/db/db.ts';
import { settings } from '@/db/schema/settings.ts';
import { allSettingsSchema, cloneDefaultSettings, type SettingKey } from '@/schemas/settings.ts';
import type { z } from '@/schemas/zod.ts';

export function mergeStoredSettings(
	storedSettings: readonly { key: string; value: unknown }[],
): z.infer<typeof allSettingsSchema> {
	const mergedSettings = cloneDefaultSettings() as Record<
		SettingKey,
		{ type: string; value: unknown; public: boolean }
	>;

	for (const { key, value } of storedSettings) {
		if (!(key in mergedSettings)) {
			continue;
		}

		const settingKey = key as SettingKey;
		const defaultSetting = mergedSettings[settingKey];
		if (value && typeof value === 'object') {
			mergedSettings[settingKey] = { ...defaultSetting, ...(value as Record<string, unknown>) };
		}
	}

	return allSettingsSchema.parse(mergedSettings);
}

let cachedSettings: { token: string; snapshot: z.output<typeof allSettingsSchema> } | undefined;

function loadSettings() {
	return mergeStoredSettings(db.select({ key: settings.key, value: settings.value }).from(settings).all());
}

export async function getSetting<Key extends SettingKey>(
	key: Key,
): Promise<z.output<typeof allSettingsSchema>[Key]['value']> {
	if (db.$client.inTransaction) return structuredClone(loadSettings()[key].value);
	const token = getDatabaseChangeToken();
	if (cachedSettings?.token !== token) cachedSettings = { token, snapshot: loadSettings() };
	return structuredClone(cachedSettings.snapshot[key].value);
}
