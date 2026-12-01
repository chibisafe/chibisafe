import { sourceMetadataInputSchema } from '@/schemas/source.ts';
import { strictObject, z } from '@/schemas/zod.ts';

const uploadResponseSchema = strictObject({
	uuid: z.string().meta({ description: 'Unique file UUID' }),
	identifier: z.string().meta({ description: 'Short file identifier used in URLs' }),
	filename: z.string().meta({ description: 'Stored filename (identifier + extension)' }),
});

export const uploadPostHeadersSchema = z
	.object({
		'chibi-folder-uuid': z.string().meta({ description: 'UUID of the folder to upload the file to' }).optional(),
		'chibi-tag-uuid': z.string().meta({ description: 'UUID of the tag to upload the file to' }).optional(),
	})
	.meta({
		description: 'Headers for a file upload request',
	});

export const uploadPostBodySchema = strictObject({
	file: z
		.string()
		.meta({ description: 'File to upload', format: 'binary', contentMediaType: 'application/octet-stream' }),
	name: z.string().meta({ description: 'Name of the file' }).optional(),
	...sourceMetadataInputSchema.shape,
}).meta({
	description: 'Body for an upload request',
	contentType: 'multipart/form-data',
});

export const uploadPostResponseSchema = uploadResponseSchema.meta({
	id: 'UploadResponse',
	description: 'Response for an upload request',
});

export const bulkUploadPostHeadersSchema = z
	.object({
		'chibi-folder-uuid': z.string().meta({ description: 'UUID of the folder to upload the file to' }).optional(),
		'chibi-tag-uuid': z.string().meta({ description: 'UUID of the tag to upload the file to' }).optional(),
	})
	.meta({
		description: 'Headers for bulk upload requests',
	});

export const bulkUploadPostBodySchema = strictObject({
	files: z
		.array(z.string().meta({ format: 'binary', contentMediaType: 'application/octet-stream' }))
		.meta({ description: 'Files to upload' }),
}).meta({
	description: 'Body for a bulk upload request',
	contentType: 'multipart/form-data',
});

export const bulkUploadPostResponseSchema = z.array(uploadResponseSchema).meta({
	description: 'Response for a bulk upload request',
});
