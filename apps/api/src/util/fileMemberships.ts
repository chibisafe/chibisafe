import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { files } from '@/db/schema/files.ts';
import { filesToFolders, folders, usersToFolders } from '@/db/schema/folders.ts';
import { filesToTags, tags } from '@/db/schema/tags.ts';
import {
	createMembershipTargetFailure,
	finalizeMembershipTargetResult,
	type MembershipMutationFailure,
} from '@/util/membershipMutations.ts';

export function mutateFoldersMembership({
	mode,
	folderUuids,
	fileUuids,
	userId,
}: {
	readonly mode: 'add' | 'remove';
	readonly folderUuids: readonly string[];
	readonly fileUuids: readonly string[];
	readonly userId: number;
}) {
	const dbFolders = folderUuids.length
		? db
				.select({
					id: folders.id,
					uuid: folders.uuid,
					ownerUserId: folders.user_id,
				})
				.from(folders)
				.where(inArray(folders.uuid, folderUuids))
				.all()
		: [];
	const foldersByUuid = new Map(dbFolders.map((folder) => [folder.uuid, folder]));
	const accessibleFolderIds = dbFolders.map((folder) => folder.id);
	const membershipRows =
		accessibleFolderIds.length > 0
			? db
					.select({
						folderId: usersToFolders.folder_id,
					})
					.from(usersToFolders)
					.where(and(eq(usersToFolders.user_id, userId), inArray(usersToFolders.folder_id, accessibleFolderIds)))
					.all()
			: [];
	const accessibleFolderIdSet = new Set(membershipRows.map((membership) => membership.folderId));

	const dbFiles = fileUuids.length
		? db
				.select({
					id: files.id,
					uuid: files.uuid,
					userId: files.user_id,
				})
				.from(files)
				.where(inArray(files.uuid, fileUuids))
				.all()
		: [];
	const dbFilesByUuid = new Map(dbFiles.map((file) => [file.uuid, file]));
	const eligibleFileIds = dbFiles.map((file) => file.id);

	const existingRelations =
		eligibleFileIds.length > 0 && accessibleFolderIds.length > 0
			? db
					.select({
						folderId: filesToFolders.folder_id,
						fileId: filesToFolders.file_id,
					})
					.from(filesToFolders)
					.where(
						and(
							inArray(filesToFolders.folder_id, accessibleFolderIds),
							inArray(filesToFolders.file_id, eligibleFileIds),
						),
					)
					.all()
			: [];
	const existingRelationKeys = new Set(existingRelations.map((relation) => `${relation.folderId}:${relation.fileId}`));

	return folderUuids.map((folderUuid) => {
		const dbFolder = foldersByUuid.get(folderUuid);
		if (!dbFolder) {
			return createMembershipTargetFailure(folderUuid, fileUuids, 'TARGET_NOT_FOUND');
		}

		if (!accessibleFolderIdSet.has(dbFolder.id)) {
			return createMembershipTargetFailure(folderUuid, fileUuids, 'TARGET_FORBIDDEN');
		}

		const isOwner = dbFolder.ownerUserId === userId;
		const failed: MembershipMutationFailure[] = [];
		const succeededFileUuids: string[] = [];
		const fileIdsToMutate: number[] = [];

		for (const fileUuid of fileUuids) {
			const dbFile = dbFilesByUuid.get(fileUuid);

			if (!dbFile) {
				failed.push({ fileUuid, code: 'FILE_NOT_FOUND' });
				continue;
			}

			if (mode === 'add' && dbFile.userId !== userId) {
				failed.push({ fileUuid, code: 'FILE_FORBIDDEN' });
				continue;
			}

			if (mode === 'remove' && !isOwner && dbFile.userId !== userId) {
				failed.push({ fileUuid, code: 'FILE_FORBIDDEN' });
				continue;
			}

			const relationExists = existingRelationKeys.has(`${dbFolder.id}:${dbFile.id}`);
			if (mode === 'add' && relationExists) {
				failed.push({ fileUuid, code: 'ALREADY_ATTACHED' });
				continue;
			}

			if (mode === 'remove' && !relationExists) {
				failed.push({ fileUuid, code: 'NOT_ATTACHED' });
				continue;
			}

			succeededFileUuids.push(fileUuid);
			fileIdsToMutate.push(dbFile.id);
		}

		if (fileIdsToMutate.length > 0) {
			db.transaction((tx) => {
				if (mode === 'add') {
					tx.insert(filesToFolders)
						.values(fileIdsToMutate.map((fileId) => ({ folder_id: dbFolder.id, file_id: fileId })))
						.run();
				} else {
					tx.delete(filesToFolders)
						.where(and(eq(filesToFolders.folder_id, dbFolder.id), inArray(filesToFolders.file_id, fileIdsToMutate)))
						.run();
				}
				tx.update(folders).set({ updated_at: new Date() }).where(eq(folders.id, dbFolder.id)).run();
			});
		}

		return finalizeMembershipTargetResult({
			targetUuid: folderUuid,
			succeededFileUuids,
			failed,
		});
	});
}

export function mutateTagsMembership({
	mode,
	tagUuids,
	fileUuids,
	userId,
}: {
	readonly mode: 'add' | 'remove';
	readonly tagUuids: readonly string[];
	readonly fileUuids: readonly string[];
	readonly userId: number;
}) {
	const dbTags = tagUuids.length
		? db
				.select({
					id: tags.id,
					uuid: tags.uuid,
					userId: tags.user_id,
				})
				.from(tags)
				.where(inArray(tags.uuid, tagUuids))
				.all()
		: [];
	const tagsByUuid = new Map(dbTags.map((tag) => [tag.uuid, tag]));

	const dbFiles = fileUuids.length
		? db
				.select({
					id: files.id,
					uuid: files.uuid,
					userId: files.user_id,
				})
				.from(files)
				.where(inArray(files.uuid, fileUuids))
				.all()
		: [];
	const dbFilesByUuid = new Map(dbFiles.map((file) => [file.uuid, file]));

	const ownedFiles = fileUuids
		.map((fileUuid) => {
			const dbFile = dbFilesByUuid.get(fileUuid);
			return dbFile && dbFile.userId === userId ? { id: dbFile.id, uuid: dbFile.uuid } : null;
		})
		.filter((file): file is { readonly id: number; readonly uuid: string } => file !== null);
	const ownedFileIds = ownedFiles.map((file) => file.id);

	const existingRelations =
		ownedFileIds.length > 0 && dbTags.length > 0
			? db
					.select({
						tagId: filesToTags.tag_id,
						fileId: filesToTags.file_id,
					})
					.from(filesToTags)
					.where(
						and(
							inArray(filesToTags.file_id, ownedFileIds),
							inArray(
								filesToTags.tag_id,
								dbTags.map((tag) => tag.id),
							),
						),
					)
					.all()
			: [];
	const existingRelationKeys = new Set(existingRelations.map((relation) => `${relation.tagId}:${relation.fileId}`));

	return tagUuids.map((tagUuid) => {
		const dbTag = tagsByUuid.get(tagUuid);
		if (!dbTag) {
			return createMembershipTargetFailure(tagUuid, fileUuids, 'TARGET_NOT_FOUND');
		}

		if (dbTag.userId !== userId) {
			return createMembershipTargetFailure(tagUuid, fileUuids, 'TARGET_FORBIDDEN');
		}

		const failed: MembershipMutationFailure[] = [];
		const succeededFileUuids: string[] = [];
		const fileIdsToMutate: number[] = [];

		for (const fileUuid of fileUuids) {
			const dbFile = dbFilesByUuid.get(fileUuid);

			if (!dbFile) {
				failed.push({ fileUuid, code: 'FILE_NOT_FOUND' });
				continue;
			}

			if (dbFile.userId !== userId) {
				failed.push({ fileUuid, code: 'FILE_FORBIDDEN' });
				continue;
			}

			const relationExists = existingRelationKeys.has(`${dbTag.id}:${dbFile.id}`);
			if (mode === 'add' && relationExists) {
				failed.push({ fileUuid, code: 'ALREADY_ATTACHED' });
				continue;
			}

			if (mode === 'remove' && !relationExists) {
				failed.push({ fileUuid, code: 'NOT_ATTACHED' });
				continue;
			}

			succeededFileUuids.push(fileUuid);
			fileIdsToMutate.push(dbFile.id);
		}

		if (fileIdsToMutate.length > 0) {
			db.transaction((tx) => {
				if (mode === 'add') {
					tx.insert(filesToTags)
						.values(fileIdsToMutate.map((fileId) => ({ tag_id: dbTag.id, file_id: fileId })))
						.run();
				} else {
					tx.delete(filesToTags)
						.where(and(eq(filesToTags.tag_id, dbTag.id), inArray(filesToTags.file_id, fileIdsToMutate)))
						.run();
				}
				tx.update(tags).set({ updated_at: new Date() }).where(eq(tags.id, dbTag.id)).run();
			});
		}

		return finalizeMembershipTargetResult({
			targetUuid: tagUuid,
			succeededFileUuids,
			failed,
		});
	});
}
