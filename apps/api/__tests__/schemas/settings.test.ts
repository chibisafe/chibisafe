import { expect, test } from 'vite-plus/test';
import { applySettingsDefaults, settingsPatchBodySchema } from '@/schemas/settings.ts';
import { generateIdentifier } from '@/util/generateIdentifier.ts';

test('settings reject values that break uploads and background processing', () => {
	for (const body of [
		{ postProcessingConcurrency: { value: 0 } },
		{ uploadChunkSize: { value: 91 * 1_024 * 1_024 } },
		{ uploadMaxSize: { value: -1 } },
		{ fileIdentifierLength: { value: 0 } },
	]) {
		expect(settingsPatchBodySchema.safeParse(body).success).toBe(false);
	}
	expect(settingsPatchBodySchema.safeParse({ defaultUserStorageQuota: { value: -1 } }).success).toBe(true);
});

for (const key of ['fileIdentifierLength', 'folderIdentifierLength'] as const) {
	test(`${key} defaults to 26 and accepts whole numbers from 6 through 64`, () => {
		expect(applySettingsDefaults({})[key].value).toBe(26);
		expect(applySettingsDefaults({ [key]: { value: 5 } })[key].value).toBe(6);
		for (const value of [6, 12, 64]) {
			const patch = settingsPatchBodySchema.parse({ [key]: { value } });
			expect(applySettingsDefaults(patch)[key].value).toBe(value);
		}
		for (const value of [5, 6.5, 65]) {
			expect(settingsPatchBodySchema.safeParse({ [key]: { value } }).success).toBe(false);
		}
	});
}

test('identifier generation respects short lengths with either alphabet', () => {
	for (const customAlphabet of [undefined, 'abc123']) {
		expect(generateIdentifier({ length: 5, customAlphabet })).toHaveLength(6);
		expect(generateIdentifier({ length: 6, customAlphabet })).toHaveLength(6);
		expect(generateIdentifier({ length: 12, customAlphabet })).toHaveLength(12);
	}
});
