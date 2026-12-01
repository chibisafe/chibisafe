import type { FileSearch } from '@/utils/libraryQueries';
import type { paths } from '@/utils/openapiSchema';
import { check, maxLength, nullable, object, pipe, string, transform, trim } from 'valibot';

export type FileSource = paths['/api/v1/files/{uuid}']['patch']['responses'][200]['content']['application/json'];
export type SourceFilters = Pick<FileSearch, 'source' | 'sourceCreator' | 'sourceDomain'>;

export function httpUrl(value: string | null | undefined): URL | null {
	if (!value) return null;
	try {
		const url = new URL(value);
		return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
	} catch {
		return null;
	}
}

export function sourceDomain(value: string | null | undefined): string | undefined {
	return (
		httpUrl(value)
			?.hostname.toLowerCase()
			.replace(/\.$/, '')
			.replace(/^www\./, '') || undefined
	);
}

export function validSourceDomain(value: string): boolean {
	return (
		value.length <= 253 &&
		/^(?:\[[0-9a-fA-F:.]+\]|[^/\\?#@:\s]+)$/.test(value) &&
		Boolean(sourceDomain(`https://${value}`))
	);
}

const sourceText = (limit: number) =>
	pipe(
		nullable(pipe(string(), trim(), maxLength(limit))),
		transform(value => value || null)
	);

export const fileSourceSchema = object({
	source: sourceText(2048),
	sourceTitle: sourceText(500),
	sourceCreator: sourceText(200),
	sourceCreatorUrl: pipe(
		sourceText(2048),
		check(value => !value || Boolean(httpUrl(value)), 'Enter an HTTP or HTTPS profile URL.')
	),
	sourcePublishedDate: pipe(
		sourceText(10),
		check(value => {
			if (!value) return true;
			const date = new Date(`${value}T00:00:00Z`);
			return (
				/^\d{4}-\d{2}-\d{2}$/.test(value) &&
				!Number.isNaN(date.getTime()) &&
				date.toISOString().startsWith(value)
			);
		}, 'Enter a valid publication date.')
	),
	sourceNotes: sourceText(4000)
});

export function fileSourceValues(metadata?: Partial<FileSource> | null): FileSource {
	return {
		source: metadata?.source ?? null,
		sourceTitle: metadata?.sourceTitle ?? null,
		sourceCreator: metadata?.sourceCreator ?? null,
		sourceCreatorUrl: metadata?.sourceCreatorUrl ?? null,
		sourcePublishedDate: metadata?.sourcePublishedDate ?? null,
		sourceNotes: metadata?.sourceNotes ?? null
	};
}

export type SourceSearchParams = {
	source?: string;
	sourceMatch?: 'exact';
	creator?: string;
	creatorMatch?: 'exact';
	domain?: string;
};

export function parseSourceSearch(search: Record<string, unknown>): SourceSearchParams {
	const text = (value: unknown, limit: number) =>
		typeof value === 'string' ? value.trim().slice(0, limit) || undefined : undefined;
	const domain = text(search.domain, 253);
	return {
		source: text(search.source, 2048),
		sourceMatch: search.sourceMatch === 'exact' ? ('exact' as const) : undefined,
		creator: text(search.creator, 200),
		creatorMatch: search.creatorMatch === 'exact' ? ('exact' as const) : undefined,
		domain: domain && validSourceDomain(domain) ? domain : undefined
	};
}

export function sourceSearchFilters(search: SourceSearchParams): SourceFilters {
	return {
		source: search.source ? { kind: search.sourceMatch ?? 'contains', value: search.source } : undefined,
		sourceCreator: search.creator ? { kind: search.creatorMatch ?? 'contains', value: search.creator } : undefined,
		sourceDomain: search.domain
	};
}

export function sourceFilterSearch(filters: SourceFilters): SourceSearchParams {
	return {
		source: filters.source?.value,
		sourceMatch: filters.source?.kind === 'exact' ? ('exact' as const) : undefined,
		creator: filters.sourceCreator?.value,
		creatorMatch: filters.sourceCreator?.kind === 'exact' ? ('exact' as const) : undefined,
		domain: filters.sourceDomain
	};
}

export function fileSourceRefreshPredicate(uuid: string): (key: readonly unknown[]) => boolean {
	return key =>
		key[0] === 'library' &&
		((key[1] === 'file' && key[2] === uuid) ||
			key[1] === 'files' ||
			key[1] === 'admin-files' ||
			key[1] === 'picker');
}
