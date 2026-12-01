import { isIP } from 'node:net';
import { noContentResponse, strictObject, uuidParamSchema, z } from '@/schemas/zod.ts';

export { uuidParamSchema };

export const ipAddressSchema = z
	.string()
	.trim()
	.refine((value) => isIP(value) !== 0, 'Enter a valid IPv4 or IPv6 address')
	.meta({ description: 'IP address' });

export const uuidNameSchema = strictObject({
	uuid: z.string().meta({ description: 'UUID' }),
	name: z.string().meta({ description: 'Name' }),
}).meta({
	id: 'UuidName',
	description: 'UUID and name pair',
});

export const shareIdentifierParamsSchema = strictObject({
	shareIdentifier: z.string(),
}).meta({
	description: 'Params for a share identifier',
});

export const shareParamsSchema = strictObject({
	uuid: z.string(),
	shareUuid: z.string(),
}).meta({
	description: 'Params for a share resource',
});

export const collaboratorParamsSchema = strictObject({
	uuid: z.string(),
	collaboratorUuid: z.string(),
}).meta({
	description: 'Params for a collaborator resource',
});

export const countResultsSchema = <ItemSchema extends z.ZodTypeAny>(
	itemSchema: ItemSchema,
	resultsDescription: string,
) =>
	strictObject({
		count: z.number().default(0).meta({ description: 'Total number of results' }),
		results: z.array(itemSchema).meta({ description: resultsDescription }),
	});

export const uuidsBodySchema = (description: string) =>
	strictObject({
		uuids: z.array(z.string()).meta({ description }),
	});

export const noContentResponseSchema = noContentResponse;

export const binaryOpenApiResponse = {
	content: {
		'application/octet-stream': {
			schema: z.string().meta({ format: 'binary' }),
		},
	},
	description: 'Binary response',
} as const;
