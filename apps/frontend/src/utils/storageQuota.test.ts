import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quotaBytes, quotaInput } from './storageQuota';

test('quota editor preserves existing byte values, including unlimited and zero', () => {
	for (const bytes of [-1, 0, 1, 1_234_567, 10_000_000_000, 1_234_567_890_123]) {
		const input = quotaInput(bytes);
		assert.equal(quotaBytes(input.amount, input.unit, input.unlimited), bytes);
	}
});
test('human-readable quota accepts decimals and rejects invalid or overflowing amounts', () => {
	assert.equal(quotaBytes('1.5', 'GB', false), 1_500_000_000);
	assert.equal(quotaBytes('2', 'TB', false), 2_000_000_000_000);
	for (const amount of ['', ' ', '-1', 'NaN', 'Infinity', '100000000'])
		assert.throws(() => quotaBytes(amount, 'TB', false));
	assert.equal(quotaBytes('', 'GB', true), -1);
});
