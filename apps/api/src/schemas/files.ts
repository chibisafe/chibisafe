import {
	ipAddressSchema,
	countResultsSchema,
	uuidNameSchema,
	uuidParamSchema,
	uuidsBodySchema,
} from '@/schemas/common.ts';
import {
	fileExifMetadataSchema,
	fileMetadataSchema,
	fileSummarySchema,
	quarantineFileSchema,
	userSummarySchema,
} from '@/schemas/entities.ts';
import { booleanQuerySchema, fileSortSchema, paginationQuerySchema } from '@/schemas/query.ts';
import {
	sourceCreatorFilterSchema,
	sourceMetadataInputSchema,
	sourceMetadataSchema,
	sourceDomainSchema,
	sourceFilterSchema,
} from '@/schemas/source.ts';
import { strictObject, z } from '@/schemas/zod.ts';

export { userSummarySchema as userSchema } from '@/schemas/entities.ts';
export { fileSummarySchema as fileSchema } from '@/schemas/entities.ts';
export { fileMetadataSchema } from '@/schemas/entities.ts';
export { fileExifMetadataSchema } from '@/schemas/entities.ts';

const collectionFileMetadataSchema = fileMetadataSchema
	.omit({ originalFilename: true })
	.extend({ originalFilename: z.string().nullable() });

const collectionFileSchema = fileSummarySchema.extend({
	isNSFW: z.boolean().optional().meta({ description: 'Whether the file belongs to an NSFW folder' }),
	fileMetadata: collectionFileMetadataSchema.nullable(),
	quarantineFile: quarantineFileSchema.nullable(),
	isOwner: z.boolean().meta({ description: 'Whether the file is owned by the user' }),
	thumbnailVersion: z.string().nullable().meta({ description: 'Version token for thumbnail cache busting' }),
	user: userSummarySchema.nullable().optional(),
});

export const filesGetResponseSchema = countResultsSchema(collectionFileSchema, 'List of files')
	.extend({ user: userSummarySchema.optional().meta({ description: 'Uploader when listing one uploader’s files' }) })
	.meta({ description: 'Response for listing files' });

export const filesSearchResponseSchema = countResultsSchema(
	collectionFileSchema.extend({
		folders: z.array(uuidNameSchema).meta({ description: 'Folders visible to the user that contain this file' }),
		tags: z.array(uuidNameSchema).meta({ description: 'The user’s tags assigned to this file' }),
	}),
	'Search result files',
);

export const fileGetParamsSchema = uuidParamSchema.meta({
	description: 'Params for getting a file',
});

export const fileGetResponseSchema = fileSummarySchema
	.extend({
		fileMetadata: fileMetadataSchema.nullable(),
		fileExifMetadata: fileExifMetadataSchema.nullable(),
		quarantineFile: quarantineFileSchema.nullable(),
		thumbnailVersion: z.string().nullable().meta({ description: 'Version token for thumbnail cache busting' }),
		tags: z.array(uuidNameSchema).meta({ description: 'Tags the file belongs to' }),
		folders: z.array(uuidNameSchema).meta({ description: 'Folders the file belongs to' }),
	})
	.meta({
		description: 'Response for getting a file',
	});

export const fileGetDownloadParamsSchema = uuidParamSchema.meta({
	description: 'Params for downloading a file',
});

export const filePostRegenerateThumbnailParamsSchema = uuidParamSchema.meta({
	description: 'Params for regenerating a thumbnail',
});

export const filePostQuarantineParamsSchema = uuidParamSchema.meta({
	description: 'Params for quarantining a file',
});

export const filePostQuarantineBodySchema = strictObject({
	reason: z.string().trim().max(2_000).optional(),
}).meta({
	description: 'Body for quarantining a file',
});

export const filePostQuarantineResponseSchema = quarantineFileSchema.meta({
	description: 'Response for quarantining a file',
});

export const fileDeleteQuarantineParamsSchema = uuidParamSchema.meta({
	description: 'Params for deleting a file from quarantine',
});

export const filesBulkDeleteBodySchema = uuidsBodySchema('UUIDs of the files to delete').meta({
	description: 'Body for bulk deleting files',
});

export const bulkFilesRegenerateThumbnailsBodySchema = uuidsBodySchema(
	'UUIDs of the files to regenerate thumbnails for',
)
	.extend({ uuids: z.array(z.string().min(1).max(64)).min(1).max(1_000) })
	.meta({
		description: 'Body for bulk regenerating thumbnails',
	});

export const bulkFilesQuarantineBodySchema = strictObject({
	uuids: z.array(z.string()).meta({ description: 'UUIDs of the files to quarantine' }),
	reason: z.string().trim().max(2_000).optional(),
}).meta({
	description: 'Body for bulk quarantining files',
});

export const bulkFilesUnquarantineBodySchema = uuidsBodySchema('UUIDs of the files to unquarantine').meta({
	description: 'Body for bulk unquarantining files',
});

export { bulkFilesUnquarantineBodySchema as bulkFilesUnQuarantineBodySchema };

export const bulkFilesRegenerateThumbnailsResponseSchema = strictObject({
	regenerated: z.array(z.string()),
	failed: z.array(z.string()),
	skipped: z.array(z.string()),
});

export const filePatchBodySchema = sourceMetadataInputSchema;
export const filePatchResponseSchema = sourceMetadataSchema;

export const filesGetQuerySchema = paginationQuerySchema.extend({
	sort: fileSortSchema.optional().meta({ description: 'Sort files before pagination. Defaults to newest.' }),
	scope: z.enum(['personal', 'all', 'uploader']).optional().meta({
		description: 'List your files, all files, or files from one uploader. Defaults to personal.',
	}),
	uploaderUuid: z.string().min(1).optional().meta({ description: 'Required for uploader scope' }),
	anonymous: booleanQuerySchema.optional().meta({
		description: 'List anonymous files',
	}),
	quarantine: booleanQuerySchema.optional().meta({
		description: 'List quarantined files',
	}),
	ip: ipAddressSchema.optional().meta({ description: 'List files uploaded from this exact IP address' }),
});

const searchScopeSchema = z.discriminatedUnion('kind', [
	strictObject({ kind: z.literal('personal') }),
	strictObject({ kind: z.literal('all') }),
	strictObject({ kind: z.literal('uploader'), uploaderUuid: z.string().min(1) }),
]);

export const filesSearchBodySchema = strictObject({
	scope: searchScopeSchema.optional().meta({
		description: 'Search your files, all files, or files from one uploader. Defaults to personal.',
	}),
	tagUuids: z.array(z.string()).optional().meta({ description: 'UUIDs of the tags to search within' }),
	folderUuid: z.string().optional().meta({ description: 'Limit results to a folder available to the user' }),
	withoutFolders: z.boolean().optional().meta({ description: 'Only include files with no folder memberships' }),
	scopeTagUuid: z.string().optional().meta({ description: 'Limit results to a tag and its descendants' }),
	query: z.string().trim().max(200).optional().meta({ description: 'Text to find in the original filename' }),
	source: sourceFilterSchema.optional(),
	sourceCreator: sourceCreatorFilterSchema.optional(),
	sourceDomain: sourceDomainSchema.optional(),
	ip: ipAddressSchema.optional().meta({ description: 'Exact upload IP address within the selected file scope' }),
	type: z.enum(['all', 'image', 'video', 'audio', 'document', 'other']).optional(),
	dateFrom: z.iso.date().optional().meta({ description: 'First upload date, inclusive (UTC)' }),
	dateTo: z.iso.date().optional().meta({ description: 'Last upload date, inclusive (UTC)' }),
	sort: fileSortSchema.optional(),
}).meta({
	description: 'Body for searching files',
});
