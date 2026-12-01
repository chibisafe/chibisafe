import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { paths } from '@/utils/openapiSchema';
import createClient from 'openapi-fetch';
import { loadOverview } from './overviewQuery';

test('overview requests five newest files and four recently updated collections with full library counts', async () => {
	const requests: Request[] = [];
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async request => {
			requests.push(request);
			return Response.json({ count: 56, results: [] });
		}
	});
	const result = await loadOverview(undefined, client);
	assert.equal(result.files.count, 56);
	assert.equal(result.folders.count, 56);
	assert.equal(result.tags.count, 56);
	const search = requests.find(request => request.method === 'POST');
	assert.ok(search);
	assert.deepEqual(await search.json(), { scope: { kind: 'personal' }, sort: 'newest' });
	assert.equal(new URL(search.url).searchParams.get('limit'), '5');
	for (const request of requests.filter(request => request.method === 'GET')) {
		const url = new URL(request.url);
		assert.equal(url.searchParams.get('limit'), '4');
		assert.equal(url.searchParams.get('sort'), 'updated');
		assert.equal(url.searchParams.get('offset'), '0');
	}
	assert.equal(requests.length, 3);
});

for (const path of ['search', 'folders', 'tags']) {
	test(`overview surfaces ${path} failures instead of reporting an empty library`, async () => {
		const client = createClient<paths>({
			baseUrl: 'https://fixture.test',
			fetch: async request =>
				new URL(request.url).pathname.endsWith(path)
					? Response.json({ message: 'Service unavailable' }, { status: 500 })
					: Response.json({ count: 0, results: [] })
		});
		await assert.rejects(loadOverview(undefined, client), { message: 'Service unavailable' });
	});
}
