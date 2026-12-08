import { formatBytes } from '@/utils/file';
import type { components } from '@/utils/openapiSchema';

export type LibraryStatistics = components['schemas']['LibraryStatistics'];
export type StatisticsSnapshot = LibraryStatistics | components['schemas']['InstanceStatistics'];
export type UploadPeriod = LibraryStatistics['uploads']['byDay'][number];
export type ActivityRange = 'days' | 'months';

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

export function formatStatisticsBytes(bytes: number): string {
	// The API allows fractional averages and totals beyond the shared formatter's TB ceiling.
	if (bytes > 0 && bytes < 0.01) return '<0.01 Bytes';
	if (bytes > 0 && bytes < 1) return `${number.format(bytes)} Bytes`;
	if (bytes >= 1e15) return `${number.format(bytes / 1e15)} PB`;
	return formatBytes(bytes);
}

export function statisticsPercentage(value: number, total: number): number {
	return total > 0 ? Math.min(100, Math.max(0, (value / total) * 100)) : 0;
}

/** Calendar buckets anchored to the snapshot, including omitted zero-activity periods. */
export function statisticsActivity(
	uploads: LibraryStatistics['uploads'],
	generatedAt: string,
	range: ActivityRange
): UploadPeriod[] {
	const snapshot = new Date(generatedAt);
	const monthly = range === 'months';
	const source = new Map((monthly ? uploads.byMonth : uploads.byDay).map(period => [period.period, period]));
	const length = monthly ? 12 : 30;
	return Array.from({ length }, (_, index) => {
		const offset = index - length + 1;
		const date = new Date(
			Date.UTC(
				snapshot.getUTCFullYear(),
				snapshot.getUTCMonth() + (monthly ? offset : 0),
				monthly ? 1 : snapshot.getUTCDate() + offset
			)
		);
		const period = date.toISOString().slice(0, monthly ? 7 : 10);
		return source.get(period) ?? { period, count: 0, bytes: 0 };
	});
}

export function statisticsDate(value: string | null, includeTime = false): string {
	if (!value) return 'No uploads yet';
	return new Intl.DateTimeFormat('en-US', {
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		timeZone: 'UTC',
		...(includeTime ? { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' } : {})
	}).format(new Date(value));
}
