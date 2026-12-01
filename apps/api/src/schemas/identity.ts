import { z } from '@/schemas/zod.ts';

export const newUsernameSchema = z
	.string()
	.trim()
	.min(3)
	.max(24)
	.regex(/^[a-z0-9_]+$/i, 'Use letters, numbers, or underscores')
	.toLowerCase();

export const newPasswordSchema = z
	.string()
	.min(12)
	.refine((password) => Buffer.byteLength(password, 'utf8') <= 72, 'Password must be at most 72 UTF-8 bytes');
