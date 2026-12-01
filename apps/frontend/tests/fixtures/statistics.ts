import type { LibraryStatistics } from '../../src/utils/statistics';

// Synthetic inventory for isolated UI checks. Never read from or write to a live library.
const recentDays = Array.from({ length: 30 }, (_, index) => ({
	period: new Date(Date.UTC(2026, 9, index - 3)).toISOString().slice(0, 10),
	count: index % 5 === 0 ? 0 : 12 + ((index * 17) % 75),
	bytes: index % 5 === 0 ? 0 : (12 + ((index * 17) % 75)) * 5_000_000
})).filter(day => day.count > 0);
const recentCount = recentDays.reduce((sum, day) => sum + day.count, 0);
const recentBytes = recentDays.reduce((sum, day) => sum + day.bytes, 0);
const days = [{ period: '2025-12-04', count: 4096 - recentCount, bytes: 46_800_000_000 - recentBytes }, ...recentDays];
const months = new Map<string, { period: string; count: number; bytes: number }>();
for (const day of days) {
	const key = day.period.slice(0, 7);
	const month = months.get(key) ?? { period: key, count: 0, bytes: 0 };
	month.count += day.count;
	month.bytes += day.bytes;
	months.set(key, month);
}

export const statisticsFixture: LibraryStatistics = {
	generatedAt: '2026-10-26T09:30:00Z',
	scope: 'personal',
	basis: 'current_inventory',
	summary: {
		totalFiles: 4096,
		totalBytes: 46_800_000_000,
		averageFileSize: 46_800_000_000 / 4094,
		filesWithMetadata: 4094,
		filesWithoutMetadata: 2,
		quarantinedFiles: 3
	},
	byCategory: [
		{ key: 'image', count: 2970, bytes: 14_400_000_000 },
		{ key: 'video', count: 602, bytes: 30_000_000_000 },
		{ key: 'audio', count: 256, bytes: 1_500_000_000 },
		{ key: 'application', count: 180, bytes: 800_000_000 },
		{ key: 'text', count: 80, bytes: 100_000_000 },
		{ key: 'other', count: 8, bytes: 0 }
	],
	byExtension: [
		{ key: 'png', count: 2970, bytes: 14_400_000_000 },
		{ key: 'mp4', count: 602, bytes: 30_000_000_000 },
		{ key: 'mp3', count: 256, bytes: 1_500_000_000 },
		{ key: 'zip', count: 180, bytes: 800_000_000 },
		{ key: 'txt', count: 78, bytes: 90_000_000 },
		{ key: 'md', count: 2, bytes: 10_000_000 },
		{ key: '', count: 8, bytes: 0 }
	],
	byMimeType: [
		{ key: 'image/png', count: 2970, bytes: 14_400_000_000 },
		{ key: 'video/mp4', count: 602, bytes: 30_000_000_000 },
		{ key: 'audio/mpeg', count: 256, bytes: 1_500_000_000 },
		{ key: 'application/zip', count: 180, bytes: 800_000_000 },
		{ key: 'text/plain', count: 80, bytes: 100_000_000 },
		{ key: 'application/octet-stream', count: 8, bytes: 0 }
	],
	uploads: {
		timezone: 'UTC',
		firstUploadAt: '2025-12-04T10:00:00Z',
		latestUploadAt: '2026-10-26T09:00:00Z',
		busiestDay: days[0],
		byDay: days,
		byMonth: [...months.values()]
	},
	largestFiles: [
		{
			uuid: 'large-1',
			filename: 'reel.mp4',
			originalFilename: 'Summer in Japan - final cut.mp4',
			mimeType: 'video/mp4',
			size: 9_000_000_000,
			createdAt: '2026-10-20T12:00:00Z',
			quarantined: false
		},
		{
			uuid: 'large-2',
			filename: 'backup.zip',
			originalFilename: 'archive.zip',
			mimeType: 'application/zip',
			size: 500_000_000,
			createdAt: '2026-10-18T12:00:00Z',
			quarantined: true
		},
		{
			uuid: 'large-3',
			filename: 'long.png',
			originalFilename:
				'a-very-long-unbroken-filename-for-a-panorama-that-should-wrap-without-overflowing-the-statistics-panel.png',
			mimeType: 'image/png',
			size: 125_000_000,
			createdAt: '2026-10-15T12:00:00Z',
			quarantined: false
		}
	],
	smallestFiles: [
		{
			uuid: 'small-1',
			filename: 'empty.txt',
			originalFilename: 'empty.txt',
			mimeType: 'text/plain',
			size: 0,
			createdAt: '2026-09-30T12:00:00Z',
			quarantined: false
		},
		{
			uuid: 'small-2',
			filename: 'hello.txt',
			originalFilename: 'hello.txt',
			mimeType: 'text/plain',
			size: 12,
			createdAt: '2026-10-05T12:00:00Z',
			quarantined: false
		}
	],
	duplicates: { filesWithHash: 4020, groups: 18, redundantFiles: 43, redundantBytes: 3_200_000_000 },
	media: {
		totalFiles: 3572,
		withDimensions: 3490,
		withoutDimensions: 82,
		landscape: 2200,
		portrait: 1050,
		nearSquare: 240
	},
	organization: {
		folders: { total: 24, populated: 20, empty: 4 },
		tags: { total: 52, populated: 48, empty: 4 },
		filesInFolders: 3020,
		filesWithTags: 2980
	},
	sources: { filesWithSource: 1200, filesWithCreator: 980, filesWithSourceMetadata: 1400 },
	processing: [
		{ status: 'completed', count: 4000 },
		{ status: 'pending', count: 8 },
		{ status: 'failed', count: 4 },
		{ status: 'skipped', count: 82 },
		{ status: 'unknown', count: 2 }
	]
};

export const emptyStatisticsFixture: LibraryStatistics = {
	generatedAt: statisticsFixture.generatedAt,
	scope: 'personal',
	basis: 'current_inventory',
	summary: {
		totalFiles: 0,
		totalBytes: 0,
		averageFileSize: null,
		filesWithMetadata: 0,
		filesWithoutMetadata: 0,
		quarantinedFiles: 0
	},
	byCategory: [],
	byExtension: [],
	byMimeType: [],
	uploads: { timezone: 'UTC', firstUploadAt: null, latestUploadAt: null, busiestDay: null, byDay: [], byMonth: [] },
	largestFiles: [],
	smallestFiles: [],
	duplicates: { filesWithHash: 0, groups: 0, redundantFiles: 0, redundantBytes: 0 },
	media: { totalFiles: 0, withDimensions: 0, withoutDimensions: 0, landscape: 0, portrait: 0, nearSquare: 0 },
	organization: {
		folders: { total: 0, populated: 0, empty: 0 },
		tags: { total: 0, populated: 0, empty: 0 },
		filesInFolders: 0,
		filesWithTags: 0
	},
	sources: { filesWithSource: 0, filesWithCreator: 0, filesWithSourceMetadata: 0 },
	processing: statisticsFixture.processing.map(({ status }) => ({ status, count: 0 }))
};
