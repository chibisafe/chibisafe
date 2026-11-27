import { strictObject, z } from '@/schemas/zod.ts';

export const fileSortSchema = z.enum(['newest', 'oldest', 'name-asc', 'name-desc', 'largest', 'smallest']);
export type FileSort = z.infer<typeof fileSortSchema>;

export const paginationQuerySchema = strictObject({
	limit: z.coerce
		.number()
		.int()
		.min(1)
		.max(1_000)
		.meta({ description: 'Number of items to return', example: 50 })
		.optional(),
	offset: z.coerce.number().int().min(0).meta({ description: 'Number of items to skip', example: 0 }).optional(),
}).meta({
	description: 'Query parameters for pagination',
});

export const collectionQuerySchema = paginationQuerySchema.extend({
	query: z.string().trim().max(200).optional(),
	sort: z.enum(['updated', 'newest', 'oldest', 'name-asc', 'name-desc']).optional(),
});

export const booleanQuerySchema = z.enum(['true', 'false']).transform((value) => value === 'true');

export const tagCollectionQuerySchema = collectionQuerySchema.extend({
	parentFor: z.string().min(1).max(64).optional(),
});

export const publicFilesQuerySchema = paginationQuerySchema.extend({
	query: z.string().trim().max(200).optional(),
	type: z.enum(['all', 'image', 'video', 'audio', 'document', 'other']).optional(),
	sort: fileSortSchema.optional(),
});
