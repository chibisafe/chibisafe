import { and, count, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { uploadSessions } from '@/db/schema/files.ts';

export function uploadReservations(userId?: number, excludeUuid?: string) {
	return db
		.select({ bytes: sql<number>`COALESCE(SUM(${uploadSessions.total_size}), 0)`, sessions: count() })
		.from(uploadSessions)
		.where(
			and(
				inArray(uploadSessions.status, ['pending', 'assembling', 'failed']),
				userId === undefined ? undefined : eq(uploadSessions.user_id, userId),
				excludeUuid ? ne(uploadSessions.uuid, excludeUuid) : undefined,
			),
		)
		.get()!;
}
