import { sourceMetadataInputSchema } from '@/schemas/source.ts';
import { uploadPostResponseSchema } from '@/schemas/upload.ts';
import { strictObject, z } from '@/schemas/zod.ts';

export const MCP_UPLOAD_MAX_BYTES = 90 * 1_024 * 1_024;

export const mcpUploadInputSchema = strictObject({
	file: strictObject({
		download_url: z.url().max(16_384).meta({ description: 'Temporary HTTPS download URL for the file bytes.' }),
		file_id: z
			.string()
			.min(1)
			.max(256)
			.meta({ description: 'Host file reference; other clients may use their own identifier.' }),
		mime_type: z.string().max(255).optional(),
		file_name: z.string().min(1).max(255).optional(),
	}),
	filename: z
		.string()
		.min(1)
		.max(255)
		.optional()
		.meta({ description: 'Override the original filename, including its extension.' }),
	...sourceMetadataInputSchema.shape,
});

export const mcpUploadResponseSchema = uploadPostResponseSchema.extend({
	fileMetadata: strictObject({ mimeType: z.string().nullable(), size: z.number().int().nonnegative() }),
});
