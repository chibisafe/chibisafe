import { sql } from 'drizzle-orm';
import fastify from 'fastify';
import { expect, test } from 'vite-plus/test';
import { db } from '@/db/db.ts';
import { createResponseCacheKey, sendCachedJsonResponse } from '@/util/cache.ts';

test('returns a fresh body and ETag after a database write', async () => {
	const app = fastify();
	db.run(sql`CREATE TEMP TABLE IF NOT EXISTS cache_response_probe (value INTEGER)`);
	db.run(sql`DELETE FROM cache_response_probe`);

	app.get('/cache-probe', (request, reply) => {
		const cacheKey = createResponseCacheKey({
			route: '/cache-probe',
			scope: 'user:1',
			revisions: [],
		});

		return sendCachedJsonResponse({
			audience: 'private',
			cacheKey,
			load: () => db.get<{ count: number }>(sql`SELECT COUNT(*) AS count FROM cache_response_probe`),
			logger: request.log,
			reply,
			request,
		});
	});

	try {
		const first = await app.inject('/cache-probe');
		expect(first.statusCode).toBe(200);
		expect(first.json()).toEqual({ count: 0 });
		const etag = first.headers.etag;
		expect(etag).toBeTypeOf('string');

		const unchanged = await app.inject({ url: '/cache-probe', headers: { 'if-none-match': etag } });
		expect(unchanged.statusCode).toBe(304);

		db.run(sql`INSERT INTO cache_response_probe (value) VALUES (1)`);
		const changed = await app.inject({ url: '/cache-probe', headers: { 'if-none-match': etag } });
		expect(changed.statusCode).toBe(200);
		expect(changed.json()).toEqual({ count: 1 });
		expect(changed.headers.etag).not.toBe(etag);
		expect(changed.headers.vary).toBe('Cookie, X-API-Key, Origin');
	} finally {
		await app.close();
		db.run(sql`DROP TABLE cache_response_probe`);
	}
});
