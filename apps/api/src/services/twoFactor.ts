import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { and, eq, lt } from 'drizzle-orm';
import { Secret, TOTP } from 'otpauth';
import QRCode from 'qrcode';
import { db } from '@/db/db.ts';
import { twoFactor } from '@/db/schema/twoFactor.ts';
import { getSetting, getSiteName } from '@/util/settings.ts';

type Factor = typeof twoFactor.$inferSelect;

export async function getTwoFactorKey() {
	const environmentSecret = process.env.JWT_SECRET;
	const secret = environmentSecret?.length ? environmentSecret : await getSetting('secret');
	if ((!secret || Buffer.byteLength(secret) < 32) && process.env.NODE_ENV === 'production') return null;
	return createHmac('sha256', secret || 'development-only-secret')
		.update('files:two-factor:v1')
		.digest();
}

export async function createTwoFactorSetup(key: Buffer, userId: number, username: string) {
	const secret = new Secret({ size: 20 });
	// The issuer is encoded twice in the QR payload, and a colon separates it from the account label.
	const siteName = (await getSiteName()).toWellFormed().replaceAll(':', '：');
	const issuer = Array.from(siteName).slice(0, 64).join('');
	const totp = new TOTP({ issuer, label: username, secret });
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', key, iv);
	cipher.setAAD(Buffer.from(String(userId)));
	const ciphertext = Buffer.concat([cipher.update(secret.base32, 'ascii'), cipher.final()]);
	return {
		secret: secret.base32,
		qrCode: await QRCode.toDataURL(totp.toString(), { width: 208 }),
		encryptedSecret: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url'),
	};
}

export function getTwoFactor(userId: number) {
	return db.select().from(twoFactor).where(eq(twoFactor.user_id, userId)).get();
}

export function matchAuthenticatorStep(factor: Factor, code: string, key: Buffer | null) {
	if (!key || !/^\d{6}$/.test(code)) return null;
	let secret: Secret;
	try {
		const encrypted = Buffer.from(factor.encrypted_secret, 'base64url');
		const decipher = createDecipheriv('aes-256-gcm', key, encrypted.subarray(0, 12));
		decipher.setAAD(Buffer.from(String(factor.user_id)));
		decipher.setAuthTag(encrypted.subarray(12, 28));
		secret = Secret.fromBase32(
			Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()]).toString('ascii'),
		);
	} catch {
		return null;
	}
	const totp = new TOTP({ secret });
	const timestamp = Date.now();
	const delta = totp.validate({ token: code, timestamp, window: 1, afterCounter: factor.last_used_step });
	return delta === null ? null : totp.counter({ timestamp }) + delta;
}

const hashRecoveryCode = (code: string) =>
	createHash('sha256').update(code.replaceAll('-', '').toLowerCase()).digest('hex');

export function createRecoveryCodes() {
	const codes = Array.from({ length: 10 }, () =>
		randomBytes(16)
			.toString('hex')
			.replaceAll(/(?<group>.{8})(?=.)/g, '$<group>-'),
	);
	return { codes, hashes: codes.map(hashRecoveryCode) };
}

// Call inside the same transaction that signs the user in or changes their factor.
export function consumeSecondFactor(factor: Factor, code: string, key: Buffer | null) {
	if (factor.last_used_step === null) return false;
	if (/^\d{6}$/.test(code)) {
		const step = matchAuthenticatorStep(factor, code, key);
		if (step === null) return false;
		return (
			db
				.update(twoFactor)
				.set({ last_used_step: step })
				.where(and(eq(twoFactor.user_id, factor.user_id), lt(twoFactor.last_used_step, step)))
				.run().changes > 0
		);
	}
	const hash = hashRecoveryCode(code);
	if (!factor.recovery_hashes?.includes(hash)) return false;
	db.update(twoFactor)
		.set({ recovery_hashes: factor.recovery_hashes.filter((value) => value !== hash) })
		.where(eq(twoFactor.user_id, factor.user_id))
		.run();
	return true;
}
