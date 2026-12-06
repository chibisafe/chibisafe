import { sourceMetadataInputSchema } from '@/schemas/source.ts';
import { uploadPostResponseSchema } from '@/schemas/upload.ts';
import { strictObject, z } from '@/schemas/zod.ts';

export const createUploadSessionBodySchema = strictObject({
	...sourceMetadataInputSchema.shape,
	filename: z.string().meta({ description: 'Original filename of the file being uploaded' }),
	totalSize: z.number().int().positive().meta({ description: 'Total size of the file in bytes' }),
	chunkSize: z.number().int().positive().meta({ description: 'Size of each chunk in bytes' }),
	transport: z
		.literal('api')
		.optional()
		.meta({ description: 'Send chunks through the API. S3 instances default to direct uploads.' }),
	folderUuid: z.string().meta({ description: 'UUID of the folder to upload into' }).optional(),
	tagUuid: z.string().meta({ description: 'UUID of the tag to associate with the upload' }).optional(),
}).meta({
	description: 'Body for creating an upload session',
});

export const createUploadSessionResponseSchema = strictObject({
	transport: z.literal('s3').optional(),
	sessionUuid: z.string().meta({ description: 'UUID of the upload session' }),
	sessionToken: z
		.string()
		.optional()
		.meta({ description: 'Send this token in X-Upload-Session-Token for anonymous sessions' }),
	totalChunks: z.number().int().meta({ description: 'Total number of chunks expected' }),
	expiresAt: z.string().meta({ description: 'ISO 8601 expiration timestamp for the session' }),
}).meta({
	id: 'CreateUploadSessionResponse',
	description: 'Response for creating an upload session',
});

export const getUploadSessionResponseSchema = strictObject({
	transport: z.literal('s3').optional(),
	sessionUuid: z.string().meta({ description: 'UUID of the upload session' }),
	status: z
		.enum(['pending', 'assembling', 'completed', 'failed', 'expired'])
		.meta({ description: 'Current session status' }),
	totalChunks: z.number().int().meta({ description: 'Total number of chunks expected' }),
	receivedChunks: z.array(z.number().int()).meta({ description: 'Indices of chunks already received' }),
	expiresAt: z.string().meta({ description: 'ISO 8601 expiration timestamp for the session' }),
	result: uploadPostResponseSchema.optional(),
}).meta({
	id: 'GetUploadSessionResponse',
	description: 'Response for getting upload session status',
});

export const uploadSessionHeadersSchema = z.object({
	'x-upload-session-token': z
		.string()
		.regex(/^[a-f0-9]{64}$/)
		.optional()
		.meta({
			description: 'Session token returned when creating an anonymous upload session',
		}),
});

export const uploadSessionParamsSchema = z.object({
	uuid: z.string().meta({ description: 'Upload session UUID' }),
});

export const uploadSessionChunkParamsSchema = z.object({
	uuid: z.string().meta({ description: 'Upload session UUID' }),
	index: z.coerce.number().int().meta({ description: 'Chunk index (0-based)' }),
});

export const uploadSessionChunkBodySchema = strictObject({
	file: z.string().meta({ description: 'Chunk data', format: 'binary', contentMediaType: 'application/octet-stream' }),
}).meta({
	description: 'Body for uploading a chunk',
	contentType: 'multipart/form-data',
});

export const uploadSessionPartResponseSchema = strictObject({ url: z.string() }).meta({
	description: 'Temporary URL for uploading one part directly to S3',
});
