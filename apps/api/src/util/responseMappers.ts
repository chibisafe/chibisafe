import type { permissionsSchema, processingStatusSchema } from '@/schemas/entities.ts';
import { type z } from '@/schemas/zod.ts';

export const EMPTY_PERMISSIONS: z.infer<typeof permissionsSchema> = {
	canUploadFiles: false,
	canCreateFolders: false,
	canCreateFolderLinks: false,
	canCreateTags: false,
	canManageFiles: false,
	canManageFolders: false,
	canManageTags: false,
	canManageSettings: false,
	canManageRoles: false,
	canManageUsers: false,
	canManageIPBans: false,
};

type NullablePermissions = Partial<Record<keyof typeof EMPTY_PERMISSIONS, boolean | null>> | null | undefined;

export function normalizePermissions(permissions: NullablePermissions) {
	return {
		canUploadFiles: Boolean(permissions?.canUploadFiles),
		canCreateFolders: Boolean(permissions?.canCreateFolders),
		canCreateFolderLinks: Boolean(permissions?.canCreateFolderLinks),
		canCreateTags: Boolean(permissions?.canCreateTags),
		canManageFiles: Boolean(permissions?.canManageFiles),
		canManageFolders: Boolean(permissions?.canManageFolders),
		canManageTags: Boolean(permissions?.canManageTags),
		canManageSettings: Boolean(permissions?.canManageSettings),
		canManageRoles: Boolean(permissions?.canManageRoles),
		canManageUsers: Boolean(permissions?.canManageUsers),
		canManageIPBans: Boolean(permissions?.canManageIPBans),
	};
}

type NullableUserSummary =
	| {
			uuid?: string | null;
			username?: string | null;
			banned?: boolean | null;
			createdAt?: unknown;
			updatedAt?: unknown;
	  }
	| null
	| undefined;

export function normalizeUserSummary(user: NullableUserSummary) {
	if (!user?.uuid) {
		return null;
	}

	return {
		uuid: user.uuid,
		username: user.username ?? '',
		banned: Boolean(user.banned),
		createdAt: user.createdAt!,
		updatedAt: user.updatedAt!,
	};
}

type NullableFileMetadata =
	| {
			uuid?: string | null;
			originalFilename?: string | null;
			source?: string | null;
			sourceCreator?: string | null;
			sourceCreatorUrl?: string | null;
			sourceTitle?: string | null;
			sourceNotes?: string | null;
			sourcePublishedDate?: string | null;
			mimeType?: string | null;
			size?: number | null;
			originalWidth?: number | null;
			originalHeight?: number | null;
			thumbnailWidth?: number | null;
			thumbnailHeight?: number | null;
			processingStatus?: z.infer<typeof processingStatusSchema> | null;
			hash?: string | null;
			ip?: string | null;
	  }
	| null
	| undefined;

export function normalizeFileMetadata(fileMetadata: NullableFileMetadata) {
	return normalizeFileMetadataVisibility(fileMetadata, { includeSensitive: true });
}

export function normalizeFileMetadataVisibility(
	fileMetadata: NullableFileMetadata,
	{ includeSensitive }: { readonly includeSensitive: boolean },
) {
	if (!fileMetadata?.uuid) {
		return null;
	}

	return {
		uuid: fileMetadata.uuid,
		originalFilename: fileMetadata.originalFilename ?? '',
		source: fileMetadata.source ?? null,
		sourceCreator: fileMetadata.sourceCreator ?? null,
		sourceCreatorUrl: fileMetadata.sourceCreatorUrl ?? null,
		sourceTitle: fileMetadata.sourceTitle ?? null,
		sourceNotes: fileMetadata.sourceNotes ?? null,
		sourcePublishedDate: fileMetadata.sourcePublishedDate ?? null,
		mimeType: fileMetadata.mimeType ?? null,
		size: fileMetadata.size ?? 0,
		originalWidth: fileMetadata.originalWidth ?? null,
		originalHeight: fileMetadata.originalHeight ?? null,
		thumbnailWidth: fileMetadata.thumbnailWidth ?? null,
		thumbnailHeight: fileMetadata.thumbnailHeight ?? null,
		processingStatus: fileMetadata.processingStatus ?? 'unknown',
		hash: includeSensitive ? (fileMetadata.hash ?? '') : null,
		ip: includeSensitive ? (fileMetadata.ip ?? null) : null,
	};
}

type NullableQuarantineFile =
	| {
			uuid?: string | null;
			identifier?: string | null;
			filename?: string | null;
			reason?: string | null;
			createdAt?: unknown;
	  }
	| null
	| undefined;

export function normalizeQuarantineFile(quarantineFile: NullableQuarantineFile) {
	if (!quarantineFile?.uuid) {
		return null;
	}

	return {
		uuid: quarantineFile.uuid,
		identifier: quarantineFile.identifier ?? '',
		filename: quarantineFile.filename ?? '',
		reason: quarantineFile.reason ?? null,
		createdAt: quarantineFile.createdAt!,
	};
}

type FileCollectionItem = {
	readonly uuid: string;
	readonly identifier: string;
	readonly filename: string;
	readonly createdAt: unknown;
	readonly isOwner: boolean;
	readonly fileMetadata: NullableFileMetadata;
	readonly quarantineFile: NullableQuarantineFile;
	readonly thumbnailVersion?: string | null;
	readonly user?: NullableUserSummary;
};

export function normalizeFileCollectionItem(
	item: FileCollectionItem,
	{
		canManageFiles = false,
		canViewOriginalFilename = false,
		includeUser = false,
	}: {
		readonly canManageFiles?: boolean;
		readonly canViewOriginalFilename?: boolean;
		readonly includeUser?: boolean;
	} = {},
) {
	const canViewSensitive = item.isOwner || canManageFiles;

	const normalizedMetadata = item.fileMetadata?.uuid
		? {
				uuid: item.fileMetadata.uuid,
				originalFilename:
					canViewSensitive || canViewOriginalFilename ? (item.fileMetadata.originalFilename ?? '') : null,
				mimeType: item.fileMetadata.mimeType ?? null,
				size: item.fileMetadata.size ?? 0,
				originalWidth: item.fileMetadata.originalWidth ?? null,
				originalHeight: item.fileMetadata.originalHeight ?? null,
				thumbnailWidth: item.fileMetadata.thumbnailWidth ?? null,
				thumbnailHeight: item.fileMetadata.thumbnailHeight ?? null,
				processingStatus: item.fileMetadata.processingStatus ?? 'unknown',
				source: item.fileMetadata.source ?? null,
				sourceCreator: item.fileMetadata.sourceCreator ?? null,
				sourceCreatorUrl: item.fileMetadata.sourceCreatorUrl ?? null,
				sourceTitle: item.fileMetadata.sourceTitle ?? null,
				sourceNotes: item.fileMetadata.sourceNotes ?? null,
				sourcePublishedDate: item.fileMetadata.sourcePublishedDate ?? null,
				hash: canViewSensitive ? (item.fileMetadata.hash ?? '') : null,
				ip: canViewSensitive ? (item.fileMetadata.ip ?? null) : null,
			}
		: null;

	const result = {
		uuid: item.uuid,
		identifier: item.identifier,
		filename: item.filename,
		createdAt: item.createdAt,
		thumbnailVersion: item.thumbnailVersion ?? null,
		isOwner: item.isOwner,
		fileMetadata: normalizedMetadata,
		quarantineFile: normalizeQuarantineFile(item.quarantineFile),
	};

	if (!includeUser) {
		return result;
	}

	return {
		...result,
		user: normalizeUserSummary(item.user),
	};
}

type NullableCoverImage =
	| {
			uuid?: string | null;
			identifier?: string | null;
			filename?: string | null;
			createdAt?: unknown;
			fileMetadata?: NullableFileMetadata;
			thumbnailVersion?: string | null;
	  }
	| null
	| undefined;

export function normalizeCoverImage(coverImage: NullableCoverImage) {
	if (!coverImage?.uuid) {
		return null;
	}

	return {
		uuid: coverImage.uuid,
		identifier: coverImage.identifier ?? '',
		filename: coverImage.filename ?? '',
		createdAt: coverImage.createdAt!,
		thumbnailVersion: coverImage.thumbnailVersion ?? null,
		fileMetadata: normalizeFileMetadata(coverImage.fileMetadata),
	};
}

export function filterPublicSettings<Value>(settings: Record<string, { public: boolean } & Value>) {
	return Object.fromEntries(Object.entries(settings).filter(([, setting]) => setting.public));
}
