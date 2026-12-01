import { count, eq, sql } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { fileMetadata, files } from '@/db/schema/files.ts';

export function getUserFileStats(userId: number) {
	const result = db
		.select({
			storageQuotaUsed: sql<number>`COALESCE(SUM(${fileMetadata.size}), 0)`,
			filesCount: count(files.id),
		})
		.from(files)
		.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
		.where(eq(files.user_id, userId))
		.get();

	return {
		storageQuotaUsed: result?.storageQuotaUsed ?? 0,
		filesCount: result?.filesCount ?? 0,
	};
}
