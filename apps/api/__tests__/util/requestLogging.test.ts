import { Writable } from 'node:stream';
import fastify from 'fastify';
import { expect, test } from 'vite-plus/test';
import { serializeRequest } from '@/util/requestLogging.ts';

test('request logs use route templates and omit query and path capabilities', async () => {
	let logs = '';
	const stream = new Writable({
		write(chunk, _encoding, done) {
			logs += chunk.toString();
			done();
		},
	});
	const app = fastify({ logger: { stream, serializers: { req: serializeRequest } } });
	app.get('/api/v1/folders/public/:identifier/files', async () => ({ ok: true }));
	app.get('/api/media/*', async () => ({ ok: true }));
	app.get('/register', async () => ({ ok: true }));
	try {
		for (const url of [
			'/api/v1/folders/public/SECRET/files',
			'/api/media/SECRET.html',
			'/register?invite=SECRET&next=%2Fshared%2FSECRET',
		]) {
			expect((await app.inject({ url })).statusCode).toBe(200);
		}
		expect(logs).toContain('/api/v1/folders/public/:identifier/files');
		expect(logs).not.toContain('SECRET');
	} finally {
		await app.close();
	}
});
