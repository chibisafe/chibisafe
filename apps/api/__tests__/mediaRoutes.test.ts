import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { S3ServiceException } from '@aws-sdk/client-s3';
import fastify from 'fastify';
import { expect, test, vi } from 'vite-plus/test';
import { mediaRoutes } from '@/util/mediaRoutes.ts';
import { readS3File, statS3File } from '@/util/s3Storage.ts';

vi.mock('@/util/s3Storage.ts', { spy: true });

const { readDirectory } = await vi.hoisted(async () => {
	const { default: fs } = await import('node:fs/promises');
	return { readDirectory: vi.spyOn(fs, 'readdir') };
});

function registerMedia(
	app: ReturnType<typeof fastify>,
	root: string,
	overrides: Partial<Omit<Parameters<typeof mediaRoutes>[1], 'root'>> = {},
) {
	return app.register(mediaRoutes, {
		root: pathToFileURL(root),
		getPath: (name) => `uploads/${name}`,
		canPreviewVideo: () => false,
		...overrides,
	});
}

test('serves uploads and thumbnails without enumerating either directory', async () => {
	const root = await mkdtemp(join(tmpdir(), 'files-media-direct-'));
	const thumbnails = join(root, 'thumbnails');
	const app = fastify();
	try {
		await mkdir(thumbnails);
		await writeFile(join(root, 'example.jpeg'), 'image content');
		await writeFile(join(thumbnails, 'example.webp'), 'preview content');
		readDirectory.mockClear();
		await registerMedia(app, root);
		await app.ready();

		for (const filename of ['example.jpeg', 'thumbnails/example.webp']) {
			const url = `/api/media/${filename}`;
			const response = await app.inject({ url });
			expect(response.statusCode).toBe(200);
			expect((await app.inject({ method: 'HEAD', url })).statusCode).toBe(200);
			const cached = await app.inject({ url, headers: { 'if-none-match': String(response.headers.etag) } });
			expect(cached.statusCode).toBe(304);
			const range = await app.inject({ url, headers: { range: 'bytes=0-4' } });
			expect(range.statusCode).toBe(206);
			expect(range.body).toBe(response.body.slice(0, 5));
			expect((await app.inject({ url: url.replace('example.', 'missing.') })).statusCode).toBe(404);
		}

		expect(
			readDirectory.mock.calls.filter(([path]) => path === root || path === `${root}/` || path === thumbnails),
		).toEqual([]);
	} finally {
		await app.close();
		await rm(root, { recursive: true, force: true });
	}
});

test('video previews serve the original’s matching still and require an available original', async () => {
	const root = await mkdtemp(join(tmpdir(), 'files-video-preview-'));
	const app = fastify();
	let eligible = true;
	try {
		await mkdir(join(root, 'thumbnails'));
		await writeFile(join(root, 'sample.mp4'), 'video content');
		await writeFile(join(root, 'thumbnails', 'sample.webp'), 'video thumbnail');
		await registerMedia(app, root, {
			canPreviewVideo: (filename, identifier) => eligible && filename === 'sample.mp4' && identifier === 'sample',
		});
		const url = '/api/media/video-previews/sample.mp4';
		const response = await app.inject({ url });
		expect(response.statusCode).toBe(200);
		expect(response.headers['content-type']).toBe('image/webp');
		expect(response.body).toBe('video thumbnail');
		expect((await app.inject({ method: 'HEAD', url })).statusCode).toBe(200);
		expect((await app.inject({ url: url + '?preview=pdf' })).headers['content-type']).toBe('image/webp');

		eligible = false;
		expect((await app.inject({ url })).statusCode).toBe(404);
		expect((await app.inject({ url: '/api/media/sample.mp4' })).statusCode).toBe(200);
		eligible = true;
		await rm(join(root, 'sample.mp4'));
		expect((await app.inject({ url })).statusCode).toBe(404);
	} finally {
		await app.close();
		await rm(root, { recursive: true, force: true });
	}
});

test('rejects private directories, traversal, and directory index files', async () => {
	const root = await mkdtemp(join(tmpdir(), 'files-media-private-'));
	const app = fastify();
	try {
		for (const directory of ['tmp', 'chunks', 'quarantine', 'thumbnails', 'folder.jpeg']) {
			await mkdir(join(root, directory));
			await writeFile(join(root, directory, 'secret.jpeg'), 'private content');
			await writeFile(join(root, directory, 'index.html'), 'private index');
		}
		await writeFile(join(root, '.secret.jpeg'), 'hidden content');
		await registerMedia(app, root);
		for (const path of [
			'',
			'tmp/secret.jpeg',
			'chunks/secret.jpeg',
			'quarantine/secret.jpeg',
			'thumbnails/secret.jpeg',
			'thumbnails/',
			'folder.jpeg',
			'.secret.jpeg',
			'thumbnails/../tmp/secret.jpeg',
			'thumbnails/%2e%2e/tmp/secret.jpeg',
			'thumbnails%2f..%2ftmp%2fsecret.jpeg',
			'thumbnails/./secret.jpeg',
			'thumbnails//secret.jpeg',
			'thumbnails\\secret.jpeg',
		]) {
			const response = await app.inject({ url: `/api/media/${path}` });
			expect(response.statusCode, path).toBe(404);
		}
	} finally {
		await app.close();
		await rm(root, { recursive: true, force: true });
	}
});

test('media is unavailable after removal and available again after restoration', async () => {
	const root = await mkdtemp(join(tmpdir(), 'files-media-'));
	const app = fastify();
	try {
		await registerMedia(app, root);
		await app.ready();
		const path = join(root, 'example.jpeg');
		const url = '/api/media/example.jpeg';
		await writeFile(path, 'image content');
		await mkdir(join(root, 'thumbnails'));
		await writeFile(join(root, 'thumbnails', 'example.webp'), 'preview content');

		const available = await app.inject({ method: 'GET', url });
		expect(available.statusCode).toBe(200);
		expect(available.body).toBe('image content');
		expect(available.headers['cache-control']).toBe('public, no-cache, must-revalidate');
		const etag = available.headers.etag;
		if (typeof etag !== 'string') throw new Error('Expected a media ETag');
		const cached = await app.inject({ method: 'GET', url, headers: { 'if-none-match': etag } });
		expect(cached.statusCode).toBe(304);
		expect(cached.body).toBe('');
		expect(cached.headers['cache-control']).toBe('public, no-cache, must-revalidate');
		const thumbnail = await app.inject({ method: 'GET', url: '/api/media/thumbnails/example.webp' });
		expect(thumbnail.statusCode).toBe(200);
		expect(thumbnail.headers['cache-control']).toBe('public, no-cache, must-revalidate');
		const head = await app.inject({ method: 'HEAD', url });
		expect(head.statusCode).toBe(200);
		expect(head.headers['cache-control']).toBe('public, no-cache, must-revalidate');

		await rm(path);
		await rm(join(root, 'thumbnails', 'example.webp'));
		const quarantined = await app.inject({ method: 'GET', url, headers: { 'if-none-match': etag } });
		expect(quarantined.statusCode).toBe(404);
		expect(quarantined.headers['cache-control']).toBe('public, no-cache, must-revalidate');
		const missingThumbnail = await app.inject({ method: 'GET', url: '/api/media/thumbnails/example.webp' });
		expect(missingThumbnail.statusCode).toBe(404);
		expect(missingThumbnail.headers['cache-control']).toBe('public, no-cache, must-revalidate');

		await writeFile(path, 'restored content');
		const restored = await app.inject({ method: 'GET', url });
		expect(restored.statusCode).toBe(200);
		expect(restored.body).toBe('restored content');
		expect(restored.headers['cache-control']).toBe('public, no-cache, must-revalidate');
	} finally {
		await app.close();
		await rm(root, { recursive: true, force: true });
	}
});

test.each(['html', 'svg'])('active %s documents receive an enforced sandbox', async (extension) => {
	const root = await mkdtemp(join(tmpdir(), 'files-media-sandbox-'));
	const app = fastify();
	try {
		await writeFile(join(root, `document.${extension}`), '<script>document.title="unsafe"</script>');
		await registerMedia(app, root);
		const response = await app.inject({ url: `/api/media/document.${extension}` });
		expect(response.statusCode).toBe(200);
		expect(response.headers['content-security-policy']).toBe('sandbox');
		const cached = await app.inject({
			url: `/api/media/document.${extension}`,
			headers: { 'if-none-match': String(response.headers.etag) },
		});
		expect(cached.statusCode).toBe(304);
		expect(cached.headers['content-security-policy']).toBe('sandbox');
	} finally {
		await app.close();
		await rm(root, { recursive: true, force: true });
	}
});

test('percent-encoded spellings of the media path keep the sandbox without leaking it to other routes', async () => {
	const root = await mkdtemp(join(tmpdir(), 'files-media-encoded-'));
	const app = fastify();
	try {
		await writeFile(join(root, 'document.html'), '<script>document.title="unsafe"</script>');
		app.get('/api/v1/other', async () => ({ ok: true }));
		await registerMedia(app, root);
		for (const url of [
			'/api/%6Dedia/document.html',
			'/api/%6d%65%64%69%61/document.html',
			'/%61pi/media/document.html',
			'/api/media/document%2Ehtml',
			'/api/media/%64ocument.html',
		]) {
			const response = await app.inject({ url });
			expect(response.statusCode, url).toBe(200);
			expect(response.headers['content-security-policy'], url).toBe('sandbox');
			expect(response.headers['cache-control'], url).toBe('public, no-cache, must-revalidate');
		}
		const missing = await app.inject({ url: '/api/%6Dedia/missing.html' });
		expect(missing.statusCode).toBe(404);
		expect(missing.headers['content-security-policy']).toBe('sandbox');

		for (const url of ['/api/v1/other', '/api/v1/unknown', '/api/%256Dedia/document.html']) {
			const response = await app.inject({ url });
			expect(response.headers['content-security-policy'], url).toBeUndefined();
			expect(response.headers['cache-control'], url).toBeUndefined();
		}
	} finally {
		await app.close();
		await rm(root, { recursive: true, force: true });
	}
});

test('PDF previews pin the MIME type without changing normal downloads, ranges, or availability checks', async () => {
	const root = await mkdtemp(join(tmpdir(), 'files-media-pdf-'));
	const app = fastify();
	let available = true;
	try {
		await writeFile(join(root, 'document.bin'), '%PDF-1.7\nfixture');
		await mkdir(join(root, 'thumbnails'));
		await writeFile(join(root, 'thumbnails/document.webp'), 'thumbnail');
		await registerMedia(app, root, { getPath: (name) => (available ? `uploads/${name}` : undefined) });
		const url = '/api/media/document.bin?preview=pdf';
		const original = await app.inject({ url: '/api/media/document.bin' });
		expect(original.headers['content-type']).toBe('application/octet-stream');
		const preview = await app.inject({ url });
		expect(preview.statusCode).toBe(200);
		expect(preview.headers['content-type']).toBe('application/pdf');
		expect(preview.headers['content-security-policy']).toBe('sandbox');
		expect(preview.body).toBe(original.body);
		expect((await app.inject({ url: '/api/media/document.bin?preview=html' })).headers['content-type']).toBe(
			'application/octet-stream',
		);
		expect((await app.inject({ url: '/api/media/thumbnails/document.webp?preview=pdf' })).headers['content-type']).toBe(
			'image/webp',
		);
		const head = await app.inject({ method: 'HEAD', url });
		expect(head.statusCode).toBe(200);
		expect(head.headers['content-type']).toBe('application/pdf');
		expect(head.body).toBe('');
		const range = await app.inject({ url, headers: { range: 'bytes=0-4' } });
		expect(range.statusCode).toBe(206);
		expect(range.headers['content-type']).toBe('application/pdf');
		expect(range.headers['content-range']).toBe(`bytes 0-4/${preview.body.length}`);
		expect(range.body).toBe('%PDF-');
		expect((await app.inject({ url, headers: { 'if-none-match': String(preview.headers.etag) } })).statusCode).toBe(
			304,
		);
		const missing = await app.inject({ url: '/api/media/missing.bin?preview=pdf' });
		expect(missing.statusCode).toBe(404);
		expect(missing.headers['content-type']).toContain('application/json');
		expect((await app.inject({ url: '/api/media/tmp/secret.bin?preview=pdf' })).statusCode).toBe(404);
		available = false;
		expect((await app.inject({ url, headers: { 'if-none-match': String(preview.headers.etag) } })).statusCode).toBe(
			404,
		);
	} finally {
		await app.close();
		await rm(root, { recursive: true, force: true });
	}
});

test('streams S3 media with byte ranges, validators, and the same quarantine check', async () => {
	const root = await mkdtemp(join(tmpdir(), 'files-media-s3-'));
	const app = fastify();
	const path = 's3/test/document.bin';
	const url = '/api/media/document.bin?preview=pdf';
	const headers = { ETag: '"remote"', LastModified: new Date('2026-01-01'), $metadata: {} };
	const read = vi.mocked(readS3File).mockImplementation(async (_path, range) => ({
		...headers,
		body: Readable.from([Buffer.from(range ? '%PDF' : '%PDF-1.7')]),
		ContentLength: range ? 4 : 8,
		ContentRange: range ? 'bytes 0-3/8' : undefined,
	}));
	vi.mocked(statS3File).mockResolvedValue({ ...headers, ContentLength: 8 });
	let available = true;
	try {
		await registerMedia(app, root, { getPath: () => (available ? path : undefined) });
		const head = await app.inject({ method: 'HEAD', url });
		expect(head.statusCode).toBe(200);
		expect(head.headers['content-length']).toBe('8');
		expect(head.body).toBe('');
		expect(read).not.toHaveBeenCalled();
		const partial = await app.inject({ url, headers: { range: 'bytes=0-3', 'if-range': '"remote"' } });
		expect(partial.statusCode).toBe(206);
		expect(partial.headers['content-range']).toBe('bytes 0-3/8');
		expect(partial.headers['content-type']).toBe('application/pdf');
		expect(partial.headers['content-security-policy']).toBe('sandbox');
		expect(partial.body).toBe('%PDF');
		expect(read).toHaveBeenLastCalledWith(path, 'bytes=0-3');
		const staleRange = await app.inject({ url, headers: { range: 'bytes=0-3', 'if-range': '"stale"' } });
		expect(staleRange.statusCode).toBe(200);
		expect(staleRange.body).toBe('%PDF-1.7');
		expect((await app.inject({ url, headers: { 'if-none-match': 'W/"remote"' } })).statusCode).toBe(304);
		available = false;
		expect((await app.inject({ url, headers: { 'if-none-match': '"remote"' } })).statusCode).toBe(404);
		expect(read).toHaveBeenCalledTimes(2);
	} finally {
		vi.mocked(readS3File).mockRestore();
		vi.mocked(statS3File).mockRestore();
		await app.close();
		await rm(root, { recursive: true, force: true });
	}
});

test.each(['local', 's3'])('video previews in %s storage require the S3 original to exist', async (storage) => {
	const root = await mkdtemp(join(tmpdir(), 'chibisafe-video-preview-s3-'));
	const app = fastify();
	const path = 's3/test/sample.mp4';
	const thumbnail = storage === 's3' ? 's3/test/thumbnails/sample.webp' : 'uploads/thumbnails/sample.webp';
	const stat = vi.mocked(statS3File).mockResolvedValue({ $metadata: {}, ContentLength: 100 });
	const read = vi.mocked(readS3File).mockResolvedValue({
		$metadata: {},
		body: Readable.from(['S3 video thumbnail']),
	});
	try {
		await mkdir(join(root, 'thumbnails'));
		if (storage === 'local') await writeFile(join(root, 'thumbnails', 'sample.webp'), 'S3 video thumbnail');
		await registerMedia(app, root, {
			getPath: (name) => {
				if (name === 'sample.mp4') return path;
				if (name === 'thumbnails/sample.webp') return thumbnail;
				return undefined;
			},
			canPreviewVideo: () => true,
		});
		const url = '/api/media/video-previews/sample.mp4?preview=pdf';
		const available = await app.inject({ url });
		expect(available.statusCode).toBe(200);
		expect(available.headers['content-type']).toBe('image/webp');
		expect(available.body).toBe('S3 video thumbnail');
		expect(stat).toHaveBeenCalledWith(path);
		if (storage === 's3') expect(read).toHaveBeenCalledWith(thumbnail, undefined);
		stat.mockRejectedValueOnce(
			new S3ServiceException({ name: 'NotFound', $fault: 'client', $metadata: { httpStatusCode: 404 } }),
		);
		expect((await app.inject({ url })).statusCode).toBe(404);
	} finally {
		stat.mockRestore();
		read.mockRestore();
		await app.close();
		await rm(root, { recursive: true, force: true });
	}
});
