import 'zod-openapi';
import { z } from 'zod/v4';

export { z };

export const dateTimeSchema = z.preprocess((value) => {
	if (value instanceof Date) {
		return value.toISOString();
	}

	return value;
}, z.iso.datetime());

export const uuidParamSchema = z.object({
	uuid: z.string(),
});

export const noContentResponse = {
	description: 'No content',
} as const;

export const binaryResponse = {
	description: 'Binary response',
} as const;

export const strictObject = <Shape extends z.ZodRawShape>(shape: Shape) => z.object(shape).strict();
