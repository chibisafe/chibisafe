import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyStatisticsFixture } from '../../tests/fixtures/statistics';
import { formatStatisticsBytes, statisticsActivity, statisticsDate, statisticsPercentage } from './statistics';

test('daily activity uses UTC snapshot dates, includes leap day, and fills omitted dates with zeros', () => {
	const uploads = {
		...emptyStatisticsFixture.uploads,
		byDay: [
			{ period: '2024-02-01', count: 99, bytes: 99 },
			{ period: '2024-02-29', count: 3, bytes: 120 },
			{ period: '2024-03-01', count: 2, bytes: 80 },
			{ period: '2024-03-03', count: 99, bytes: 99 }
		]
	};
	const result = statisticsActivity(uploads, '2024-03-02T00:01:00Z', 'days');
	assert.equal(result.length, 30);
	assert.equal(result[0].period, '2024-02-02');
	assert.deepEqual(result.slice(-3), [
		{ period: '2024-02-29', count: 3, bytes: 120 },
		{ period: '2024-03-01', count: 2, bytes: 80 },
		{ period: '2024-03-02', count: 0, bytes: 0 }
	]);
	assert.equal(
		result.reduce((sum, day) => sum + day.count, 0),
		5
	);
});

test('monthly buckets cross years on month starts and exclude future and out-of-range inventory', () => {
	const uploads = {
		...emptyStatisticsFixture.uploads,
		byMonth: [
			{ period: '2024-01', count: 99, bytes: 99 },
			{ period: '2024-02', count: 8, bytes: 80 },
			{ period: '2025-01', count: 2, bytes: 20 },
			{ period: '2025-02', count: 99, bytes: 99 }
		]
	};
	const result = statisticsActivity(uploads, '2025-01-31T23:59:59Z', 'months');
	assert.equal(result.length, 12);
	assert.deepEqual(result[0], { period: '2024-02', count: 8, bytes: 80 });
	assert.deepEqual(result[1], { period: '2024-03', count: 0, bytes: 0 });
	assert.deepEqual(result.at(-1), { period: '2025-01', count: 2, bytes: 20 });
	assert.equal(
		result.reduce((sum, month) => sum + month.bytes, 0),
		100
	);
});

test('empty inventory keeps a complete zero-valued calendar and percentages stay finite', () => {
	for (const range of ['days', 'months'] as const) {
		const result = statisticsActivity(emptyStatisticsFixture.uploads, '2026-10-26T09:30:00Z', range);
		assert.ok(result.every(period => period.count === 0 && period.bytes === 0));
	}
	assert.equal(statisticsPercentage(0, 0), 0);
	assert.ok(Math.abs(statisticsPercentage(1, 3) - 100 / 3) < 1e-12);
	assert.equal(statisticsPercentage(4, 3), 100);
});

test('size and date labels handle zero-byte files, fractional means, large totals, and UTC boundaries', () => {
	assert.equal(formatStatisticsBytes(0), '0 Bytes');
	assert.equal(formatStatisticsBytes(0.5), '0.5 Bytes');
	assert.equal(formatStatisticsBytes(0.001), '<0.01 Bytes');
	assert.equal(formatStatisticsBytes(46_800_000_000), '46.8 GB');
	assert.equal(formatStatisticsBytes(Number.MAX_SAFE_INTEGER), '9.01 PB');
	assert.equal(statisticsDate(null), 'No uploads yet');
	assert.equal(statisticsDate('2026-10-01T00:01:00Z'), 'Oct 1, 2026');
});
