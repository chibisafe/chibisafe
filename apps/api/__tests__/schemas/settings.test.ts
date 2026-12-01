import { expect, test } from 'vite-plus/test';
import { settingsPatchBodySchema } from '@/schemas/settings.ts';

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
