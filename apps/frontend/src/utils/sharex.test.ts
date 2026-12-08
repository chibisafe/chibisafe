import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createShareXConfig } from './sharex';

const siteName = 'Kyoto "Files"';

test('ShareX uses the current single-file upload contract and backend media host', () => {
	const config = JSON.parse(
		createShareXConfig('  sample-key  ', 'https://vault.example', 'https://files.example/', siteName)
	);
	assert.equal(config.Name, siteName);
	assert.equal(config.RequestURL, 'https://vault.example/api/v1/upload');
	assert.equal(config.RequestMethod, 'POST');
	assert.equal(config.Body, 'MultipartFormData');
	assert.equal(config.FileFormName, 'file');
	assert.deepEqual(config.Headers, { 'x-api-key': 'sample-key' });
	assert.equal(config.URL, 'https://files.example/{json:filename}');
	assert.equal('ThumbnailURL' in config, false);
});

test('ShareX rejects empty keys and serializes key text safely', () => {
	assert.throws(() => createShareXConfig('   ', 'https://vault.example', '', siteName), /Enter an API key/);
	const key = 'key"with\\special-characters';
	const config = JSON.parse(createShareXConfig(key, 'https://vault.example', '', siteName));
	assert.equal(config.Headers['x-api-key'], key);
	assert.equal(config.URL, 'https://vault.example/{json:filename}');
});

test('ShareX resolves container media paths against the public frontend origin', () => {
	const config = JSON.parse(createShareXConfig('sample-key', 'https://vault.example', '/api/media', siteName));
	assert.equal(config.RequestURL, 'https://vault.example/api/v1/upload');
	assert.equal(config.URL, 'https://vault.example/api/media/{json:filename}');
});
