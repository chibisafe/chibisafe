import {
	collaboratorParamsSchema,
	countResultsSchema,
	shareIdentifierParamsSchema,
	shareParamsSchema,
	uuidParamSchema,
} from '@/schemas/common.ts';
import {
	coverImageSchema,
	fileMetadataSchema,
	fileSummarySchema,
	folderSummarySchema,
	collaboratorSchema,
	shareSchema,
} from '@/schemas/entities.ts';
import { privateSourceFields } from '@/schemas/source.ts';
import { strictObject, z } from '@/schemas/zod.ts';

export { folderSummarySchema as folderSchema } from '@/schemas/entities.ts';
export { collaboratorSchema } from '@/schemas/entities.ts';
export { shareSchema } from '@/schemas/entities.ts';

export const foldersPostBodySchema = strictObject({
	name: folderSummarySchema.shape.name,
	description: folderSummarySchema.shape.description.optional(),
	isNSFW: folderSummarySchema.shape.isNSFW.optional(),
}).meta({
	description: 'Body for creating an folder',
});

export const foldersPostResponseSchema = folderSummarySchema;

export const foldersGetResponseSchema = countResultsSchema(
	strictObject({
		...folderSummarySchema.shape,
		isOwner: z.boolean().meta({ description: 'Whether the user is the owner of the folder' }),
		filesCount: z.number().default(0).meta({ description: 'Number of files in the folder' }),
		coverImage: coverImageSchema.nullable(),
	}),
	'List of folders',
).meta({
	description: 'Response for listing folders',
});

export const folderGetParamsSchema = uuidParamSchema.meta({
	description: 'Params for getting an folder',
});

export const folderGetResponseSchema = folderSummarySchema.extend({
	isOwner: z.boolean().meta({ description: 'Whether the user is the owner of the folder' }),
});

export const folderPatchParamsSchema = uuidParamSchema.meta({
	description: 'Params for patching an folder',
});

export const folderPatchBodySchema = strictObject({
	name: folderSummarySchema.shape.name.optional(),
	description: folderSummarySchema.shape.description.optional(),
	isNSFW: folderSummarySchema.shape.isNSFW.optional(),
}).meta({
	description: 'Body for patching an folder',
});

export const folderPatchResponseSchema = folderGetResponseSchema;

export const folderDeleteParamsSchema = uuidParamSchema.meta({
	description: 'Params for deleting an folder',
});

export const folderGetFilesParamsSchema = uuidParamSchema.meta({
	description: 'Params for listing files of an folder',
});

export const folderGetCollaboratorsParamsSchema = uuidParamSchema.meta({
	description: 'Params for listing collaborators of an folder',
});

export const folderGetCollaboratorsResponseSchema = z.array(collaboratorSchema).meta({
	description: 'Response for listing collaborators of an folder',
});

export const folderPutCollaboratorsParamsSchema = uuidParamSchema.meta({
	description: 'Params for patching an folder',
});

export const folderPutCollaboratorsBodySchema = z
	.union([
		strictObject({ uuid: z.string().min(1).max(64).meta({ description: 'UUID of the collaborator to add' }) }),
		strictObject({
			username: z.string().trim().min(1).max(100).meta({ description: 'Username of the collaborator to add' }),
		}),
	])
	.meta({
		description: 'Body for adding collaborators to an folder',
	});

export const folderPutCollaboratorsResponseSchema = z.array(collaboratorSchema).meta({
	description: 'Response for adding collaborators to an folder',
});

export const folderDeleteCollaboratorsParamsSchema = collaboratorParamsSchema.meta({
	description: 'Params for patching an folder',
});

export const folderPostShareParamsSchema = uuidParamSchema.meta({
	description: 'Params for sharing a folder',
});

export const folderPostShareBodySchema = strictObject({
	expiresAt: shareSchema.shape.expiresAt.optional(),
	allowZipDownload: z.boolean().optional(),
}).meta({
	description: 'Body for sharing a folder',
});

export const folderPostShareResponseSchema = shareSchema;

export const folderGetShareParamsSchema = uuidParamSchema.meta({
	description: 'Params for getting shares of an folder',
});

export const folderGetShareResponseSchema = z.array(shareSchema).meta({
	description: 'Response for getting shares of an folder',
});

export const folderPatchShareParamsSchema = shareParamsSchema.meta({
	description: 'Params for patching a share of an folder',
});

export const folderPatchShareBodySchema = strictObject({
	expiresAt: shareSchema.shape.expiresAt.optional(),
	allowZipDownload: z.boolean().optional(),
})
	.refine((body) => body.expiresAt !== undefined || body.allowZipDownload !== undefined, {
		message: 'Provide an expiry or ZIP download permission.',
	})
	.meta({
		description: 'Body for patching a share of an folder',
	});

export const folderPatchShareResponseSchema = shareSchema;

export const folderDeleteShareParamsSchema = shareParamsSchema.meta({
	description: 'Params for deleting a share of an folder',
});

export const folderPostPurgeParamsSchema = uuidParamSchema.meta({
	description: 'Params for purging files of a folder',
});

export const folderGetZipFilesParamsSchema = uuidParamSchema.meta({
	description: 'Params for getting a zip of files of an folder',
});

export const folderBulkDeleteBodySchema = strictObject({
	uuids: z.array(z.string()).meta({ description: 'UUIDs of the folders to delete' }),
}).meta({
	description: 'Body for bulk deleting folders',
});

export const bulkFileFolderBodySchema = strictObject({
	uuids: z.array(z.string()).meta({ description: 'UUIDs of the files to folders' }),
}).meta({
	description: 'Body for bulk getting files to folders',
});

export const folderGetPublicParamsSchema = shareIdentifierParamsSchema.meta({
	description: 'Params for getting a public folder',
});

export const folderGetPublicResponseSchema = folderSummarySchema.extend({
	canDownloadZip: z.boolean(),
	filesCount: z.number().default(0).meta({ description: 'Number of files in the folder' }),
	coverImage: coverImageSchema
		.extend({ fileMetadata: fileMetadataSchema.omit(privateSourceFields).nullable() })
		.nullable(),
});

export const folderGetPublicFilesParamsSchema = shareIdentifierParamsSchema.meta({
	description: 'Params for getting public files',
});

export const folderGetPublicFilesResponseSchema = countResultsSchema(
	strictObject({
		...fileSummarySchema.shape,
		isNSFW: z.boolean().optional(),
		thumbnailVersion: z.string().nullable(),
		fileMetadata: fileMetadataSchema.omit({ originalFilename: true, ip: true, ...privateSourceFields }).nullable(),
	}),
	'List of files',
).meta({
	description: 'Response for listing files',
});
