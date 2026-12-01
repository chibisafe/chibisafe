import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { inviteExpiry, inviteStatus, localDateTime, requireOk } from './management';

describe('invite lifecycle', () => {
	const now = Date.parse('2026-09-27T10:00:00Z');
	const invite = { redeemedAt: null, revokedAt: null, expiresAt: null };
	test('expiry becomes inactive at the boundary while historical states take precedence', () => {
		assert.equal(inviteStatus(invite, now), 'Active');
		assert.equal(inviteStatus({ ...invite, expiresAt: new Date(now).toISOString() }, now), 'Expired');
		assert.equal(inviteStatus({ ...invite, expiresAt: new Date(now + 1).toISOString() }, now), 'Active');
		assert.equal(inviteStatus({ ...invite, revokedAt: '2026-09-20', expiresAt: '2026-09-21' }, now), 'Revoked');
		assert.equal(inviteStatus({ ...invite, redeemedAt: '2026-09-20', expiresAt: '2026-09-21' }, now), 'Redeemed');
	});
	test('blank expiry means never and invalid or past dates cannot be submitted', () => {
		assert.equal(inviteExpiry(''), null);
		assert.throws(() => inviteExpiry('not-a-date'), /future/);
		assert.throws(() => inviteExpiry('2000-01-01T00:00'), /future/);
	});
	test('local datetime editing preserves a future instant to the minute', () => {
		const instant = new Date(Date.now() + 86_400_000);
		instant.setSeconds(0, 0);
		assert.equal(inviteExpiry(localDateTime(instant.toISOString())), instant.toISOString());
		assert.equal(localDateTime(null), '');
	});
});

test('no-content mutations succeed, while backend errors stay visible', () => {
	assert.doesNotThrow(() => requireOk({ response: new Response(null, { status: 204 }) }));
	assert.throws(
		() =>
			requireOk({
				response: new Response(null, { status: 400 }),
				error: { message: 'Built-in roles cannot be deleted.' }
			}),
		/Built-in roles cannot be deleted/
	);
});
