import { describe, expect, test } from 'vite-plus/test';
import { hashPassword, verifyPassword } from '@/services/password.ts';

// Generated with @node-rs/bcrypt 1.10.9 before upgrading to version 2.
const legacyHash = '$2b$12$Cx82VaLDwZpV67Yvjj2Uau5qjn1gEfmm/Za8AAPpErROGiWYcBEjG';

describe('passwords', () => {
	test('creates hashes with the configured cost and verifies passwords', async () => {
		const password = 'new-account-password';
		const hashedPassword = await hashPassword(password);

		expect(hashedPassword).toMatch(/^\$2b\$12\$/);
		await expect(verifyPassword(password, hashedPassword)).resolves.toBe(true);
		await expect(verifyPassword('wrong-password', hashedPassword)).resolves.toBe(false);
	});

	test('accepts existing stored hashes and rejects incorrect passwords', async () => {
		await expect(verifyPassword('legacy-account-password', legacyHash)).resolves.toBe(true);
		await expect(verifyPassword('wrong-password', legacyHash)).resolves.toBe(false);
	});
});
