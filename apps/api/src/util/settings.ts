import { inArray } from 'drizzle-orm';
import { db, getDatabaseChangeToken } from '@/db/db.ts';
import { settings } from '@/db/schema/settings.ts';
import {
	type allSettingsSchema,
	applySettingsDefaults,
	DEFAULT_SETTINGS,
	type SettingKey,
} from '@/schemas/settings.ts';
import type { z } from '@/schemas/zod.ts';

export function mergeStoredSettings(
	storedSettings: readonly { key: string; value: unknown }[],
): z.infer<typeof allSettingsSchema> {
	return applySettingsDefaults(Object.fromEntries(storedSettings.map(({ key, value }) => [key, value])));
}

let cachedSettings: { token: string; snapshot: z.output<typeof allSettingsSchema> } | undefined;
const settingKeys = Object.keys(DEFAULT_SETTINGS);

function loadSettings() {
	return mergeStoredSettings(
		db
			.select({ key: settings.key, value: settings.value })
			.from(settings)
			.where(inArray(settings.key, settingKeys))
			.all(),
	);
}

export async function getSetting<Key extends SettingKey>(
	key: Key,
): Promise<z.output<typeof allSettingsSchema>[Key]['value']> {
	if (db.$client.inTransaction) return structuredClone(loadSettings()[key].value);
	const token = getDatabaseChangeToken();
	if (cachedSettings?.token !== token) cachedSettings = { token, snapshot: loadSettings() };
	return structuredClone(cachedSettings.snapshot[key].value);
}

export async function getSiteName(): Promise<string> {
	return (await getSetting('siteName')).trim() || 'chibisafe';
}
