import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Webhook, createBody, deliveryState, readSettings, updateBody } from './webhooks';

test('subscriptions are required and optional data is off by default', () => {
	const form = new FormData();
	assert.throws(() => readSettings(form, 'json'), /event/);
	form.set('events', 'user.signed_up');
	form.set('name', '  Test  ');
	assert.deepEqual(readSettings(form, 'json'), {
		name: 'Test',
		events: ['user.signed_up'],
		enabled: false,
		template: null,
		details: []
	});
});

test('provider changes exclude stale fields and custom JSON is parsed only for generic webhooks', () => {
	const form = new FormData();
	form.set('events', 'file.uploaded');
	form.set('details', 'link');
	form.set('enabled', 'on');
	form.set('url', 'https://test.example/path');
	form.set('token', 'token');
	form.set('recipient', '123');
	form.set('payload', '{');
	assert.throws(() => readSettings(form, 'json'), /valid JSON/);
	const telegram = createBody(form, 'telegram', readSettings(form, 'telegram'));
	assert.equal(telegram.url, undefined);
	assert.deepEqual(telegram.options, { token: 'token', recipient: '123' });
	assert.equal(telegram.template, null);
	form.set('payload', '{"message":"{{message}}"}');
	const json = createBody(form, 'json', readSettings(form, 'json'));
	assert.deepEqual(json.options, {});
	assert.deepEqual(json.template?.payload, { message: '{{message}}' });
	assert.deepEqual(json.details, ['link']);
	assert.equal(json.enabled, true);
});

test('updates retain custom settings and omit read-only fields', () => {
	const hook: Webhook = {
		id: '123',
		name: 'Test',
		kind: 'json',
		enabled: true,
		host: 'test.example',
		events: ['upload.failed'],
		history: [],
		details: ['username'],
		template: { payload: false }
	};
	assert.deepEqual(updateBody(hook), {
		name: 'Test',
		enabled: true,
		events: hook.events,
		details: hook.details,
		template: { payload: false }
	});
});

test('retry is available only for terminal failures including connection errors', () => {
	const entry = { id: '1', created: 1, event: 'webhook.test', attempts: 1 };
	for (const [status, due, state] of [
		[null, 10, 'Queued'],
		[0, 10, 'Retry scheduled'],
		[500, 10, 'Retry scheduled'],
		[0, null, 'Failed'],
		[400, null, 'Failed'],
		[204, null, 'Delivered'],
		[null, null, 'Unknown']
	] as const)
		assert.equal(deliveryState({ ...entry, status, due }), state);
});
