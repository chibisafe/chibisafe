import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { files } from '@/db/schema/files.ts';
import { filesToFolders, folders } from '@/db/schema/folders.ts';

// Apply the warning wherever a file appears, including search and tag covers.
// One query per page avoids loading folder memberships separately for every file.
export function markNSFWFiles<Item extends { uuid: string }>(items: readonly Item[]) {
	if (!items.length) return [] as (Item & { isNSFW: boolean })[];
	const rows = db
		.selectDistinct({ uuid: files.uuid })
		.from(files)
		.innerJoin(filesToFolders, eq(files.id, filesToFolders.file_id))
		.innerJoin(folders, eq(folders.id, filesToFolders.folder_id))
		.where(
			and(
				inArray(
					files.uuid,
					items.map((item) => item.uuid),
				),
				eq(folders.is_nsfw, true),
			),
		)
		.all();
	const sensitive = new Set(rows.map((row) => row.uuid));
	return items.map((item) => ({ ...item, isNSFW: sensitive.has(item.uuid) }));
}

export function markNSFWCovers<Item extends { coverImage: { uuid: string } | null }>(items: readonly Item[]) {
	const covers = markNSFWFiles(items.flatMap((item) => (item.coverImage ? [item.coverImage] : [])));
	const sensitive = new Set(covers.filter((cover) => cover.isNSFW).map((cover) => cover.uuid));
	return items.map((item) => ({
		...item,
		coverImage: item.coverImage ? { ...item.coverImage, isNSFW: sensitive.has(item.coverImage.uuid) } : null,
	}));
}
