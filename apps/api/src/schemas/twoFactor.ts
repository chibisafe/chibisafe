import { strictObject, z } from '@/schemas/zod.ts';

export const secondFactorCodeSchema = z.string().trim().min(1).max(64);

export const twoFactorStatusSchema = strictObject({
	enabled: z.boolean(),
});

export const twoFactorSetupSchema = strictObject({
	secret: z.string(),
	qrCode: z.string(),
});

export const twoFactorConfirmBodySchema = strictObject({
	password: z.string().max(1_024),
	code: z
		.string()
		.trim()
		.regex(/^\d{6}$/),
});

export const twoFactorDisableBodySchema = strictObject({
	password: z.string().max(1_024),
	code: secondFactorCodeSchema,
});

export const twoFactorRecoverySchema = strictObject({
	recoveryCodes: z.array(z.string()),
});
