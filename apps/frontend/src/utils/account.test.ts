import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import * as v from 'valibot';
import { expiryMilliseconds, parseSettingsSection, validateRegistration } from './account';
import { authenticationOptionsSchema, registrationOptionsSchema } from './passkeys';

describe('account input validation', () => {
	test('registration follows backend identity constraints including UTF-8 bytes', () => {
		assert.equal(validateRegistration('senchou', 'a'.repeat(12), 'a'.repeat(12)), null);
		assert.notEqual(validateRegistration(' x ', 'a'.repeat(12), 'a'.repeat(12)), null);
		assert.notEqual(validateRegistration('senchou', 'short', 'short'), null);
		assert.equal(validateRegistration('senchou', 'あ'.repeat(24), 'あ'.repeat(24)), null);
		assert.notEqual(validateRegistration('senchou', 'あ'.repeat(25), 'あ'.repeat(25)), null);
		assert.equal(validateRegistration('senchou', 'a'.repeat(12), 'b'.repeat(12)), 'Passwords do not match.');
	});
	test('expiry uses milliseconds and rejects zero, negative, and non-finite input', () => {
		assert.equal(expiryMilliseconds(''), null);
		assert.equal(expiryMilliseconds('30'), 2_592_000_000);
		for (const value of ['0', '-1', 'Infinity', 'NaN', 'abc', '1e100'])
			assert.throws(() => expiryMilliseconds(value));
	});
	test('only known settings deep links are accepted', () => {
		assert.equal(parseSettingsSection('api-keys'), 'api-keys');
		assert.equal(parseSettingsSection('statistics'), 'statistics');
		assert.equal(parseSettingsSection('storage'), 'statistics');
		assert.equal(parseSettingsSection('admin'), undefined);
		assert.equal(parseSettingsSection({}), undefined);
	});
});

describe('WebAuthn options boundary', () => {
	test('keeps challenge, RP and verification requirements intact', () => {
		const options = { challenge: 'abc', rpId: 'localhost', userVerification: 'required', timeout: 60_000 };
		assert.deepEqual(v.parse(authenticationOptionsSchema, options), options);
		assert.equal(v.safeParse(authenticationOptionsSchema, { challenge: 1 }).success, false);
	});
	test('keeps registration identity, algorithms, exclusion and resident-key requirements', () => {
		const options = {
			challenge: 'abc',
			rp: { id: 'localhost', name: 'chibisafe' },
			user: { id: 'abc', name: 'senchou', displayName: 'senchou' },
			pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
			excludeCredentials: [{ id: 'abc', type: 'public-key', transports: ['internal'] }],
			authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
			extensions: { credProps: true }
		};
		assert.deepEqual(v.parse(registrationOptionsSchema, options), options);
		assert.equal(v.safeParse(registrationOptionsSchema, { ...options, user: null }).success, false);
	});
});
