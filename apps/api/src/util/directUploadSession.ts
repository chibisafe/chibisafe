import { eq } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { files, mediaCleanup, type uploadSessions } from '@/db/schema/files.ts';
import { cleanupChunks } from '@/util/processFile.ts';
import { abortS3Upload, listS3UploadParts } from '@/util/s3Storage.ts';

type UploadSession = typeof uploadSessions.$inferSelect;

export const MIN_S3_PART_SIZE = 5 * 1_024 * 1_024;

export function uploadChunkSize(session: UploadSession, index: number) {
	return Math.min(session.chunk_size, session.total_size - index * session.chunk_size);
}

export async function listVerifiedUploadParts(session: UploadSession, path: string, uploadId: string) {
	const parts = await listS3UploadParts(path, uploadId);
	return parts
		.flatMap(({ PartNumber, Size, ETag }) => {
			if (
				PartNumber === undefined ||
				PartNumber < 1 ||
				PartNumber > session.total_chunks ||
				Size !== uploadChunkSize(session, PartNumber - 1) ||
				!ETag
			)
				return [];
			return [{ PartNumber, ETag }];
		})
		.sort((first, second) => first.PartNumber - second.PartNumber);
}

export function queueUnpublishedUpload(path: string) {
	if (!db.select({ id: files.id }).from(files).where(eq(files.path, path)).get()) {
		db.insert(mediaCleanup).values({ path }).onConflictDoNothing().run();
	}
}

export async function cleanupUploadStaging({ uuid, s3_path, s3_upload_id }: UploadSession) {
	if (!s3_path) {
		await cleanupChunks(uuid);
		return;
	}
	if (s3_upload_id) await abortS3Upload(s3_path, s3_upload_id);
	queueUnpublishedUpload(s3_path);
}
