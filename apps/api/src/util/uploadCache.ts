import {
	bumpRevision,
	getFilesRevisionKey,
	getFolderRevisionKey,
	getFoldersRevisionKey,
	getTagRevisionKey,
	getTagsRevisionKey,
	getViewerRevisionKey,
} from '@/util/cache.ts';

type UploadCompletionCacheContext = {
	readonly folderUuid?: string | null | undefined;
	readonly revisionKeys: readonly string[];
	readonly sessionUuid?: string | undefined;
	readonly tagUuid?: string | null | undefined;
	readonly userId?: number | null | undefined;
};

type InvalidateUploadCompletionCacheOptions = {
	readonly bumpRevisionFn?: (...keys: readonly string[]) => Promise<void>;
	readonly onError?: (error: unknown, context: UploadCompletionCacheContext) => void;
};

export function getUploadCompletionRevisionKeys({
	folderUuid,
	tagUuid,
	userId,
}: {
	readonly folderUuid?: string | null | undefined;
	readonly tagUuid?: string | null | undefined;
	readonly userId?: number | null | undefined;
}) {
	if (userId === null || userId === undefined) {
		return [];
	}

	return [
		getViewerRevisionKey(userId),
		getFilesRevisionKey(userId),
		getFoldersRevisionKey(userId),
		getTagsRevisionKey(userId),
		...(folderUuid ? [getFolderRevisionKey(userId, folderUuid)] : []),
		...(tagUuid ? [getTagRevisionKey(userId, tagUuid)] : []),
	];
}

export async function invalidateUploadCompletionCache(
	{
		folderUuid,
		sessionUuid,
		tagUuid,
		userId,
	}: {
		readonly folderUuid?: string | null | undefined;
		readonly sessionUuid?: string | undefined;
		readonly tagUuid?: string | null | undefined;
		readonly userId?: number | null | undefined;
	},
	{
		bumpRevisionFn = bumpRevision,
		onError = defaultUploadCompletionCacheErrorHandler,
	}: InvalidateUploadCompletionCacheOptions = {},
) {
	const revisionKeys = getUploadCompletionRevisionKeys({ folderUuid, tagUuid, userId });

	if (!revisionKeys.length) {
		return;
	}

	const context: UploadCompletionCacheContext = {
		folderUuid,
		revisionKeys,
		sessionUuid,
		tagUuid,
		userId,
	};

	try {
		await bumpRevisionFn(...revisionKeys);
	} catch (error) {
		onError(error, context);
	}
}

export function logUploadCompletionCacheInvalidationError(error: unknown, context: UploadCompletionCacheContext) {
	console.error('Failed to invalidate upload completion cache', {
		error,
		...context,
	});
}

function defaultUploadCompletionCacheErrorHandler(error: unknown, context: UploadCompletionCacheContext): never {
	throw error instanceof Error
		? error
		: new Error(`Failed to invalidate upload completion cache: ${JSON.stringify(context)}`);
}
