import type Database from 'better-sqlite3';
import { migrate as drizzleMigrate } from 'drizzle-orm/better-sqlite3/migrator';
import { hashInviteToken } from '@/util/inviteToken.ts';

// The invite migration hashes existing tokens in the same transaction as the schema change.
export function migrate(
	db: Parameters<typeof drizzleMigrate>[0] & { $client: Database.Database },
	config: Parameters<typeof drizzleMigrate>[1],
) {
	db.$client.function('files_invite_hash', { deterministic: true }, (token: unknown) => {
		if (typeof token !== 'string') throw new Error('Invalid legacy invite token');
		return hashInviteToken(token);
	});
	drizzleMigrate(db, config);
}
