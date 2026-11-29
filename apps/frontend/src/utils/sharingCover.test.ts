import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { publicFolder as folder } from '../../tests/fixtures/publicSharing';
import { MAX_COVER_BYTES, fetchSharingCover, sharingCoverURLs } from './sharingCover.server';

test('cover selection preserves thumbnails, versions, originals, and configured CDN paths', () => {
	assert.deepEqual(
		sharingCoverURLs(folder, new URL('https://cdn.test/media/')).map(url => url.href),
		['https://cdn.test/media/thumbnails/cover.webp?v=version', 'https://cdn.test/media/cover.png']
	);
	const metadata = folder.coverImage!.fileMetadata!;
	const item = {
		...folder,
		coverImage: {
			...folder.coverImage!,
			fileMetadata: { ...metadata, processingStatus: 'skipped' as const }
		}
	};
	assert.deepEqual(
		sharingCoverURLs(item, new URL('https://vault.test/api/media/')).map(url => url.pathname),
		['/api/media/cover.png']
	);
	for (const mimeType of ['video/mp4', 'image/svg+xml'])
		assert.deepEqual(
			sharingCoverURLs(
				{
					...item,
					coverImage: {
						...item.coverImage,
						fileMetadata: { ...metadata, mimeType, processingStatus: 'skipped' }
					}
				},
				new URL('https://vault.test/api/media/')
			),
			[]
		);
});

test('cover selection refuses traversal paths, oversized originals, and absent covers', () => {
	const cover = folder.coverImage!;
	for (const filename of ['../cover.png', 'https://attacker.test/cover.png', '//attacker.test/cover.png'])
		assert.deepEqual(
			sharingCoverURLs(
				{
					...folder,
					coverImage: {
						...cover,
						identifier: '../escape',
						filename,
						fileMetadata: { ...cover.fileMetadata!, processingStatus: 'skipped' }
					}
				},
				new URL('https://vault.test/api/media/')
			),
			[]
		);
	assert.deepEqual(
		sharingCoverURLs(
			{
				...folder,
				coverImage: {
					...cover,
					fileMetadata: { ...cover.fileMetadata!, size: MAX_COVER_BYTES + 1, processingStatus: 'skipped' }
				}
			},
			new URL('https://vault.test/api/media/')
		),
		[]
	);
	assert.deepEqual(sharingCoverURLs({ ...folder, coverImage: null }, new URL('https://vault.test/api/media/')), []);
});

test('media fetches stay anonymous, refuse redirects and active content, and cap streamed bytes and time', async () => {
	const bytes = await readFile(new URL('../../tests/fixtures/sharing-cover.jpg', import.meta.url));
	// Keep a valid raster signature, so rejection proves the size limit rather than format detection.
	const oversized = Buffer.alloc(MAX_COVER_BYTES + 1);
	bytes.copy(oversized);
	const requests: { path: string; cookie: string | null; authorization: string | null }[] = [];
	const server = createServer((request, response) => {
		const path = request.url;
		requests.push({
			path: path ?? '',
			cookie: request.headers.cookie ?? null,
			authorization: request.headers.authorization ?? null
		});
		response.setHeader('Content-Type', 'image/jpeg');
		if (path === '/redirect') {
			response.writeHead(302, { Location: '/target' });
			response.end();
		} else if (path === '/svg') {
			response.setHeader('Content-Type', 'image/png');
			response.end('<svg/>');
		} else if (path === '/mime') {
			response.setHeader('Content-Type', 'image/svg+xml');
			response.end(bytes);
		} else if (path === '/oversize') {
			response.setHeader('Content-Length', String(MAX_COVER_BYTES + 1));
			response.end(oversized);
		} else if (path === '/stream') {
			response.write(oversized.subarray(0, MAX_COVER_BYTES / 2));
			response.end(oversized.subarray(MAX_COVER_BYTES / 2));
		} else if (path === '/slow') {
			response.write(bytes.subarray(0, 8));
			const timer = setTimeout(() => response.end(), 1000);
			response.on('close', () => clearTimeout(timer));
		} else response.end(bytes);
	});
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
	const address = server.address();
	assert.ok(address && typeof address !== 'string');
	const origin = `http://127.0.0.1:${address.port}`;
	const url = (path: string) => new URL(path, origin);
	try {
		assert.deepEqual(await fetchSharingCover([url('/redirect'), url('/valid')], AbortSignal.timeout(1000)), bytes);
		assert.ok(!requests.some(request => request.path === '/target'));
		assert.ok(requests.every(request => request.cookie === null && request.authorization === null));
		for (const path of ['/svg', '/mime', '/oversize', '/stream'])
			assert.equal(await fetchSharingCover([url(path)], AbortSignal.timeout(1000)), undefined, path);
		assert.equal(await fetchSharingCover([url('/slow')], AbortSignal.timeout(20)), undefined);
	} finally {
		await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
	}
});
