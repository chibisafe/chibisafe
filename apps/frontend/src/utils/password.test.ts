import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { paths } from '@/utils/openapiSchema';
import createClient from 'openapi-fetch';
import { changePassword } from './password';

test('password change sends only the exact old/new passwords to PATCH users/me', async () => {
	const oldPassword = ' old password ';
	const newPassword = ' new password ';
	let requests = 0;
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async request => {
			requests++;
			assert.equal(request.method, 'PATCH');
			assert.equal(new URL(request.url).pathname, '/api/v1/users/me');
			assert.deepEqual(await request.json(), { oldPassword, newPassword });
			return Response.json({ uuid: 'user' });
		}
	});
	await changePassword({ oldPassword, newPassword, confirmation: newPassword }, client);
	assert.equal(requests, 1);
});
test('password validation blocks missing current, short, mismatched, and oversized UTF-8 input', async () => {
	let requests = 0;
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async () => {
			requests++;
			return Response.json({});
		}
	});
	for (const input of [
		{ oldPassword: '', newPassword: 'a'.repeat(12), confirmation: 'a'.repeat(12) },
		{ oldPassword: 'old', newPassword: 'short', confirmation: 'short' },
		{ oldPassword: 'old', newPassword: 'a'.repeat(12), confirmation: 'b'.repeat(12) },
		{ oldPassword: 'old', newPassword: 'あ'.repeat(25), confirmation: 'あ'.repeat(25) }
	])
		await assert.rejects(changePassword(input, client));
	assert.equal(requests, 0);
	await changePassword({ oldPassword: 'old', newPassword: 'あ'.repeat(24), confirmation: 'あ'.repeat(24) }, client);
	assert.equal(requests, 1);
});
test('password change surfaces backend rejection and connection errors', async () => {
	const input = { oldPassword: 'old', newPassword: 'a'.repeat(12), confirmation: 'a'.repeat(12) };
	for (const status of [400, 401, 403, 409, 429]) {
		const client = createClient<paths>({
			baseUrl: 'https://fixture.test',
			fetch: async () => Response.json({ message: `Rejected ${status}` }, { status })
		});
		await assert.rejects(changePassword(input, client), new RegExp(`Rejected ${status}`));
	}
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async () => {
			throw new Error('Connection failed');
		}
	});
	await assert.rejects(changePassword(input, client), /Connection failed/);
});
