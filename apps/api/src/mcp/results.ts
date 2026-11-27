import { oauthUrls } from '@/mcp/config.ts';
import type { fileMetadataSchema, fileSummarySchema, quarantineFileSchema } from '@/schemas/entities.ts';
import { fileMembershipsPostResponseSchema } from '@/schemas/fileMemberships.ts';
import { fileGetResponseSchema, filesGetResponseSchema, filesSearchResponseSchema } from '@/schemas/files.ts';
import {
	folderGetShareResponseSchema,
	folderPostShareResponseSchema,
	foldersGetResponseSchema,
} from '@/schemas/folders.ts';
import { mcpUploadResponseSchema } from '@/schemas/mcpUpload.ts';
import { statisticsGetResponseSchema } from '@/schemas/statistics.ts';
import { tagsGetResponseSchema } from '@/schemas/tags.ts';
import type { z } from '@/schemas/zod.ts';

type MediaFile = Pick<z.output<typeof fileSummarySchema>, 'filename'> & {
	readonly fileMetadata: Pick<z.output<typeof fileMetadataSchema>, 'mimeType'> | null;
	readonly quarantineFile?: Pick<z.output<typeof quarantineFileSchema>, 'uuid'> | null;
};

function withMediaUrls<File extends MediaFile>(file: File) {
	const url = file.quarantineFile ? null : `${oauthUrls().origin}/api/media/${encodeURIComponent(file.filename)}`;
	return { ...file, url, imageUrl: file.fileMetadata?.mimeType?.startsWith('image/') ? url : null };
}

export function fileResult(value: unknown) {
	return { data: withMediaUrls(fileGetResponseSchema.parse(value)), isError: false };
}

export function uploadResult(value: unknown) {
	return { data: withMediaUrls(mcpUploadResponseSchema.parse(value)), isError: false };
}

export function statisticsResult(value: unknown) {
	return { data: statisticsGetResponseSchema.parse(value), isError: false };
}

export function filesResult(value: unknown) {
	const response = filesGetResponseSchema.parse(value);
	return { data: { ...response, results: response.results.map(withMediaUrls) }, isError: false };
}

export function searchResult(value: unknown) {
	const response = filesSearchResponseSchema.parse(value);
	return { data: { ...response, results: response.results.map(withMediaUrls) }, isError: false };
}

function withCoverUrls<Collection extends { coverImage: MediaFile | null }>(collection: Collection) {
	return { ...collection, coverImage: collection.coverImage ? withMediaUrls(collection.coverImage) : null };
}

export function foldersResult(value: unknown) {
	const response = foldersGetResponseSchema.parse(value);
	return { data: { ...response, results: response.results.map(withCoverUrls) }, isError: false };
}

export function tagsResult(value: unknown) {
	const response = tagsGetResponseSchema.parse(value);
	return { data: { ...response, results: response.results.map(withCoverUrls) }, isError: false };
}

function publicShare(share: ReturnType<typeof folderPostShareResponseSchema.parse>) {
	return { ...share, url: `${oauthUrls().origin}/api/v1/folders/public/${encodeURIComponent(share.identifier)}` };
}

export function shareResult(value: unknown) {
	return { data: publicShare(folderPostShareResponseSchema.parse(value)), isError: false };
}

export function shareListResult(value: unknown) {
	return { data: { shares: folderGetShareResponseSchema.parse(value).map(publicShare) }, isError: false };
}

export function membershipResult(value: unknown) {
	const data = fileMembershipsPostResponseSchema.parse(value);
	return { data, isError: data.results.some((target) => target.status !== 'success') };
}
