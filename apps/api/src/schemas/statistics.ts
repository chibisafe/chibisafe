import { processingStatusSchema } from '@/schemas/entities.ts';
import { strictObject, z } from '@/schemas/zod.ts';

const count = z.number().int().nonnegative();
const bytes = count.meta({ description: 'Size in bytes, without unit conversion or rounding' });
const usage = strictObject({ count, bytes });
const collectionUsage = strictObject({ total: count, populated: count, empty: count });
const file = strictObject({
	uuid: z.string(),
	filename: z.string(),
	originalFilename: z.string(),
	mimeType: z.string(),
	size: bytes,
	createdAt: z.iso.datetime(),
	quarantined: z.boolean(),
});
const activity = strictObject({ period: z.string(), ...usage.shape });

export const statisticsGetQuerySchema = strictObject({
	topLimit: z.coerce.number().int().min(1).max(20).default(5).meta({
		description: 'Maximum number of largest and smallest files to return (1–20)',
	}),
});

export const statisticsGetResponseSchema = strictObject({
	generatedAt: z.iso.datetime(),
	scope: z.literal('personal'),
	basis: z.literal('current_inventory'),
	summary: strictObject({
		totalFiles: count,
		totalBytes: bytes,
		averageFileSize: z.number().nonnegative().nullable().meta({
			description: 'Mean bytes per file with metadata; null when no file sizes are known',
		}),
		filesWithMetadata: count,
		filesWithoutMetadata: count,
		quarantinedFiles: count,
	}),
	byCategory: z.array(usage.extend({ key: z.string() })),
	byMimeType: z.array(usage.extend({ key: z.string() })),
	byExtension: z.array(usage.extend({ key: z.string() })).meta({
		description: 'Lowercase final extension of the original filename, without a dot; empty string for no extension',
	}),
	uploads: strictObject({
		timezone: z.literal('UTC'),
		firstUploadAt: z.iso.datetime().nullable(),
		latestUploadAt: z.iso.datetime().nullable(),
		busiestDay: activity.nullable(),
		byDay: z.array(activity),
		byMonth: z.array(activity),
	}).meta({ description: 'Upload dates of files still in the library; periods with no files are omitted' }),
	largestFiles: z.array(file),
	smallestFiles: z.array(file),
	duplicates: strictObject({
		filesWithHash: count,
		groups: count,
		redundantFiles: count,
		redundantBytes: bytes,
	}).meta({
		description: 'Exact stored-hash matches within this library; redundant values exclude one copy per group',
	}),
	media: strictObject({
		totalFiles: count,
		withDimensions: count,
		withoutDimensions: count,
		landscape: count,
		portrait: count,
		nearSquare: count,
	}).meta({ description: 'Images and videos only. Near-square means width/height is between 0.95 and 1.05 inclusive' }),
	organization: strictObject({
		folders: collectionUsage,
		tags: collectionUsage,
		filesInFolders: count,
		filesWithTags: count,
	}).meta({
		description:
			'Owned folders and tags only; populated means containing at least one owned file. Counts use direct memberships, not descendant tags',
	}),
	sources: strictObject({ filesWithSource: count, filesWithCreator: count, filesWithSourceMetadata: count }),
	processing: z.array(strictObject({ status: processingStatusSchema, count })).meta({
		description: 'Files without metadata are counted as unknown',
	}),
}).meta({
	id: 'LibraryStatistics',
	description:
		'Current personal inventory, including quarantined files. Unknown sizes contribute zero bytes. Excludes deleted files, download counts, bandwidth, and historical storage growth',
});
