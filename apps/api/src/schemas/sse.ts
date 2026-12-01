import { strictObject, z } from '@/schemas/zod.ts';

const filePostProcessingCompletedEventSchema = strictObject({
	id: z.string().meta({ description: 'ULID event identifier' }),
	event: z.literal('file.postProcessing.completed'),
	data: strictObject({
		uuid: z.string().meta({ description: 'File UUID' }),
		identifier: z.string().meta({ description: 'File identifier' }),
		filename: z.string().meta({ description: 'File name' }),
	}),
});

const filePostProcessingFailedEventSchema = strictObject({
	id: z.string().meta({ description: 'ULID event identifier' }),
	event: z.literal('file.postProcessing.failed'),
	data: strictObject({
		uuid: z.string().meta({ description: 'File UUID' }),
		identifier: z.string().meta({ description: 'File identifier' }),
		filename: z.string().meta({ description: 'File name' }),
	}),
});

const uploadSessionAssemblingEventSchema = strictObject({
	id: z.string().meta({ description: 'ULID event identifier' }),
	event: z.literal('upload.session.assembling'),
	data: strictObject({
		sessionUuid: z.string().meta({ description: 'Upload session UUID' }),
	}),
});

const uploadSessionCompletedEventSchema = strictObject({
	id: z.string().meta({ description: 'ULID event identifier' }),
	event: z.literal('upload.session.completed'),
	data: strictObject({
		sessionUuid: z.string().meta({ description: 'Upload session UUID' }),
		fileUuid: z.string().meta({ description: 'Completed file UUID' }),
		identifier: z.string().meta({ description: 'File identifier' }),
		filename: z.string().meta({ description: 'File name' }),
	}),
});

const uploadSessionFailedEventSchema = strictObject({
	id: z.string().meta({ description: 'ULID event identifier' }),
	event: z.literal('upload.session.failed'),
	data: strictObject({
		sessionUuid: z.string().meta({ description: 'Upload session UUID' }),
		error: z.string().meta({ description: 'Upload error message' }),
	}),
});

export const sseEventSchema = z
	.discriminatedUnion('event', [
		filePostProcessingCompletedEventSchema,
		filePostProcessingFailedEventSchema,
		uploadSessionAssemblingEventSchema,
		uploadSessionCompletedEventSchema,
		uploadSessionFailedEventSchema,
	])
	.meta({
		id: 'SSEEvent',
		description: 'Server-Sent Event payload. Delivered as `event:`, `data:`, `id:` fields per the SSE protocol.',
	});
