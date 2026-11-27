import { createHash } from 'node:crypto';
import { and, eq, gt, lt } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { passkeyChallenges } from '@/db/schema/passkeyChallenges.ts';

const CHALLENGE_TTL_MS = 5 * 60_000;
const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export function storeChallenge(key: string, challenge: string) {
	const now = new Date();
	db.delete(passkeyChallenges).where(lt(passkeyChallenges.expires_at, now)).run();
	db.insert(passkeyChallenges)
		.values({ key_hash: hashKey(key), challenge, expires_at: new Date(now.getTime() + CHALLENGE_TTL_MS) })
		.onConflictDoUpdate({
			target: passkeyChallenges.key_hash,
			set: { challenge, expires_at: new Date(now.getTime() + CHALLENGE_TTL_MS) },
		})
		.run();
}

export function consumeChallenge(key: string): string | null {
	const entry = db
		.delete(passkeyChallenges)
		.where(and(eq(passkeyChallenges.key_hash, hashKey(key)), gt(passkeyChallenges.expires_at, new Date())))
		.returning({ challenge: passkeyChallenges.challenge })
		.get();
	return entry?.challenge ?? null;
}
