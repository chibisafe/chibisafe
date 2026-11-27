import { eq, inArray } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { folders, filesToFolders } from '@/db/schema/folders.ts';
import { tags, filesToTags } from '@/db/schema/tags.ts';
import { users } from '@/db/schema/users.ts';
import { bumpRevision, bumpViewerResources, getFolderRevisionKey, getTagRevisionKey } from '@/util/cache.ts';

// Quarantine changes affect owner, shared collection, and administrator views.
export async function invalidateQuarantineViews(
	fileIds: number[],
	affectedFolders?: { uuid: string }[],
	affectedTags?: { uuid: string }[],
) {
	const folderIds =
		affectedFolders ??
		db
			.selectDistinct({ uuid: folders.uuid })
			.from(folders)
			.innerJoin(filesToFolders, eq(folders.id, filesToFolders.folder_id))
			.where(inArray(filesToFolders.file_id, fileIds))
			.all();
	const tagIds =
		affectedTags ??
		db
			.selectDistinct({ uuid: tags.uuid })
			.from(tags)
			.innerJoin(filesToTags, eq(tags.id, filesToTags.tag_id))
			.where(inArray(filesToTags.file_id, fileIds))
			.all();
	if (folderIds.length)
		db.update(folders)
			.set({ zipped_at: null })
			.where(
				inArray(
					folders.uuid,
					folderIds.map((folder) => folder.uuid),
				),
			)
			.run();
	await Promise.all(
		db
			.select({ id: users.id })
			.from(users)
			.all()
			.map(async ({ id }) => {
				await bumpViewerResources(id);
				await bumpRevision(
					...folderIds.map(({ uuid }) => getFolderRevisionKey(id, uuid)),
					...tagIds.map(({ uuid }) => getTagRevisionKey(id, uuid)),
				);
			}),
	);
}
