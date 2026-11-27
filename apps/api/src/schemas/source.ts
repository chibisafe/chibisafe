import { strictObject, z } from '@/schemas/zod.ts';
import { getSourceDomain } from '@/util/sourceDomain.ts';

export const sourceSchema = z.string().trim().max(2_048).meta({
	description: 'Where the file came from: a URL or other reference. Blank clears the source.',
});

export const sourceInputSchema = sourceSchema.nullable().transform((value) => (value === '' ? null : value));

export const sourceCreatorSchema = z
	.string()
	.trim()
	.max(200)
	.meta({ description: 'Creator or artist name supplied by the file owner.' });
export const sourceCreatorInputSchema = sourceCreatorSchema
	.nullable()
	.transform((value) => (value === '' ? null : value));

const sourceCreatorUrlInputSchema = z
	.string()
	.trim()
	.max(2_048)
	.refine((value) => {
		if (!value) return true;
		const url = URL.parse(value);
		return url?.protocol === 'https:' || url?.protocol === 'http:';
	}, 'Enter a valid HTTP or HTTPS profile URL.')
	.nullable()
	.transform((value) => (value === '' ? null : value));
const sourceTitleInputSchema = z
	.string()
	.trim()
	.max(500)
	.nullable()
	.transform((value) => (value === '' ? null : value));
const sourceNotesInputSchema = z
	.string()
	.trim()
	.max(4_000)
	.nullable()
	.transform((value) => (value === '' ? null : value));
const sourcePublishedDateInputSchema = z
	.string()
	.trim()
	.pipe(z.union([z.iso.date(), z.literal('')]))
	.nullable()
	.transform((value) => (value === '' ? null : value));

export const sourceMetadataInputSchema = strictObject({
	source: sourceInputSchema.optional(),
	sourceCreator: sourceCreatorInputSchema.optional(),
	sourceCreatorUrl: sourceCreatorUrlInputSchema
		.optional()
		.meta({ description: 'HTTP(S) creator profile or portfolio URL. Blank or null clears it.' }),
	sourceTitle: sourceTitleInputSchema
		.optional()
		.meta({ description: 'Original artwork or post title. Blank or null clears it.' }),
	sourceNotes: sourceNotesInputSchema
		.optional()
		.meta({ description: 'Plain-text context or attribution notes. Blank or null clears it.' }),
	sourcePublishedDate: sourcePublishedDateInputSchema.optional().meta({
		description: 'Original publication date as YYYY-MM-DD, without a time or timezone. Blank or null clears it.',
	}),
});

export const sourceMetadataSchema = strictObject({
	source: z.string().nullable(),
	sourceCreator: z.string().nullable(),
	sourceCreatorUrl: z.string().nullable(),
	sourceTitle: z.string().nullable(),
	sourceNotes: z.string().nullable(),
	sourcePublishedDate: z.iso.date().nullable(),
});

export const privateSourceFields = {
	source: true,
	sourceCreator: true,
	sourceCreatorUrl: true,
	sourceTitle: true,
	sourceNotes: true,
	sourcePublishedDate: true,
} as const;
export const sourceCreatorFilterSchema = z
	.discriminatedUnion('kind', [
		strictObject({ kind: z.literal('contains'), value: sourceCreatorSchema.min(1) }),
		strictObject({ kind: z.literal('exact'), value: sourceCreatorSchema.min(1) }),
	])
	.meta({ description: 'Match part or all of the creator name, ignoring case.' });

export const sourceFilterSchema = z
	.discriminatedUnion('kind', [
		strictObject({ kind: z.literal('contains'), value: sourceSchema.min(1) }),
		strictObject({ kind: z.literal('exact'), value: sourceSchema.min(1) }),
	])
	.meta({ description: 'Match source text case-insensitively, or match the complete stored source exactly.' });

export const sourceDomainSchema = z
	.string()
	.trim()
	.min(1)
	.max(253)
	.regex(/^(?:\[[0-9a-fA-F:.]+\]|[^/\\?#@:\s]+)$/, 'Enter a hostname without a protocol, path, or port.')
	.transform((value, ctx) => {
		const domain = getSourceDomain(`https://${value}`);
		if (domain) return domain;
		ctx.addIssue({ code: 'custom', message: 'Enter a valid source domain.' });
		return z.NEVER;
	})
	.meta({
		description:
			'HTTP(S) source hostname. Case, a trailing dot, and the www prefix are ignored; other subdomains match separately.',
	});
