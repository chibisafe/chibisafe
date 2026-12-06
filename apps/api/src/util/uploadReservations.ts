import { and, count, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { uploadSessions } from '@/db/schema/files.ts';

export function uploadReservations(userId?: number | null, excludeUuid?: string) {
	const owner =
		userId === null
			? and(isNull(uploadSessions.user_id), isNotNull(uploadSessions.anonymous_token_hash))
			: userId === undefined
				? undefined
				: eq(uploadSessions.user_id, userId);
	return db
		.select({ bytes: sql<number>`COALESCE(SUM(${uploadSessions.total_size}), 0)`, sessions: count() })
		.from(uploadSessions)
		.where(
			and(
				inArray(uploadSessions.status, ['pending', 'assembling', 'failed']),
				owner,
				excludeUuid ? ne(uploadSessions.uuid, excludeUuid) : undefined,
			),
		)
		.get()!;
}
