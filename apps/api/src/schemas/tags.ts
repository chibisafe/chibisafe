import { countResultsSchema, uuidNameSchema, uuidParamSchema } from '@/schemas/common.ts';
import { coverImageSchema, tagSummarySchema } from '@/schemas/entities.ts';
import { strictObject, z } from '@/schemas/zod.ts';

export const tagSchema = tagSummarySchema;

export const tagsPostBodySchema = strictObject({
	parents: z.array(z.string().meta({ description: 'UUID of the parent tag' })).optional(),
	name: z.string().meta({ description: 'Name of the tag' }),
}).meta({
	description: 'Body for creating a tag',
});

export const tagsPostResponseSchema = tagSchema;

export const tagsGetResponseSchema = countResultsSchema(
	strictObject({
		...tagSchema.shape,
		parents: z.array(uuidNameSchema).meta({ description: 'Direct parent tags' }),
		filesCount: z.number().default(0).meta({ description: 'Number of files in the tag' }),
		coverImage: coverImageSchema.nullable(),
	}),
	'List of tags',
).meta({
	description: 'Response for listing tags',
});

export const tagGetParamsSchema = uuidParamSchema.meta({
	description: 'Params for getting a tag',
});

export const tagGetResponseSchema = strictObject({
	...tagSchema.shape,
	parents: z.array(uuidNameSchema).meta({ description: 'Direct parent tags' }),
	children: z.array(uuidNameSchema).meta({ description: 'Direct child tags' }),
});

export const tagPatchParamsSchema = uuidParamSchema.meta({
	description: 'Params for patching a tag',
});

export const tagPatchBodySchema = strictObject({
	name: tagSchema.shape.name.optional(),
	parents: z.array(z.string().min(1).max(64)).max(200).optional().meta({ description: 'Direct parent tag UUIDs' }),
}).meta({
	description: 'Body for patching a tag',
});

export const tagPatchResponseSchema = tagSchema;

export const tagDeleteParamsSchema = uuidParamSchema.meta({
	description: 'Params for deleting a tag',
});

export const tagGetFilesParamsSchema = uuidParamSchema.meta({
	description: 'Params for listing files of a tag',
});

export const tagBulkDeleteBodySchema = strictObject({
	uuids: z.array(z.string()).meta({ description: 'UUIDs of the tags to delete' }),
}).meta({
	description: 'Body for bulk deleting tags',
});
