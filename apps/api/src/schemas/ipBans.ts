import { countResultsSchema, ipAddressSchema, uuidParamSchema } from '@/schemas/common.ts';
import { fileMetadataSchema, fileSummarySchema, ipBanSummarySchema, quarantineFileSchema } from '@/schemas/entities.ts';
import { strictObject, z } from '@/schemas/zod.ts';

export const ipBanSchema = ipBanSummarySchema;

export const ipBansPostBodySchema = strictObject({
	ip: ipAddressSchema,
	reason: z.string().trim().max(2_000).optional().meta({ description: 'Reason for the IP ban' }),
}).meta({
	description: 'Body for creating an IP ban',
});

export const ipBansPostResponseSchema = ipBanSchema;

export const ipBansGetResponseSchema = countResultsSchema(ipBanSchema, 'List of IP bans').meta({
	description: 'Response for listing IP bans',
});

export const ipBanGetParamsSchema = uuidParamSchema.meta({
	description: 'Params for getting an IP ban',
});

export const ipBanGetResponseSchema = ipBanSchema;

export const ipBanPatchParamsSchema = uuidParamSchema.meta({
	description: 'Params for patching an IP ban',
});

export const ipBanPatchBodySchema = strictObject({
	ip: ipBansPostBodySchema.shape.ip.optional(),
	reason: ipBansPostBodySchema.shape.reason,
}).meta({
	description: 'Body for patching an IP ban',
});

export const ipBanPatchResponseSchema = ipBanSchema;

export const ipBanDeleteParamsSchema = uuidParamSchema.meta({
	description: 'Params for deleting an IP ban',
});

export const ipBanGetFilesParamsSchema = uuidParamSchema.meta({
	description: 'Params for listing files of an IP ban',
});

const ipBanFileResultSchema = strictObject({
	...fileSummarySchema.shape,
	isNSFW: z.boolean().optional(),
	fileMetadata: fileMetadataSchema.nullable(),
	quarantineFile: quarantineFileSchema.nullable(),
});

export const ipBanGetFilesResponseSchema = countResultsSchema(ipBanFileResultSchema, 'List of files').meta({
	description: 'Response for listing files',
});

export const ipBanPostPurgeParamsSchema = uuidParamSchema.meta({
	description: 'Params for purging an IP ban',
});
