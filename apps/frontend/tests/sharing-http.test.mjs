import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, copyFileSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import sharp from 'sharp';
import { AI_CRAWLERS } from '../src/utils/crawling.ts';

// Build with pnpm build, then opt in with SHARING_HTTP_TEST=1.
describe('sharing metadata and crawling over production HTTP', { skip: process.env.SHARING_HTTP_TEST !== '1' }, () => {
	let fixture;
	let frontend;
	let frontendContainer;
	let baseURL;
	let directory;
	let log;
	let revoked = false;
	let mutable = {};
	let coverBytes;
	let videoThumbnail;
	const defaultSiteName = 'change-me';
	let siteName = defaultSiteName;
	let minimalist = false;
	const settingsRequest = { path: '/api/v1/settings', cookie: null };
	const folderRequest = { path: '/api/v1/folders/public/public', cookie: null };
	const requests = [];
	const imageURL = path =>
		`https://vault.test${path}?v=3-${createHash('sha256').update(siteName).digest('hex').slice(0, 16)}`;

	const folder = {
		uuid: 'folder',
		name: 'Photos <summer> & friends',
		description: 'A public collection',
		isNSFW: false,
		createdAt: '2026-10-02T00:00:00Z',
		updatedAt: '2026-10-02T00:00:00Z',
		filesCount: 1,
		canDownloadZip: false,
		coverImage: {
			uuid: 'file',
			identifier: 'cover',
			filename: 'cover.png',
			createdAt: '2026-10-02T00:00:00Z',
			thumbnailVersion: 'v1',
			fileMetadata: {
				uuid: 'metadata',
				originalFilename: '',
				mimeType: 'image/png',
				size: 1000,
				originalWidth: 1600,
				originalHeight: 900,
				thumbnailWidth: 800,
				thumbnailHeight: 450,
				processingStatus: 'completed',
				hash: null,
				ip: null
			}
		}
	};

	const decode = value =>
		value
			.replaceAll('&amp;', '&')
			.replaceAll('&quot;', '"')
			.replaceAll('&lt;', '<')
			.replaceAll('&gt;', '>')
			.replaceAll('&#x27;', "'");
	function meta(html, key) {
		const tags = [...html.matchAll(/<meta\s[^>]+>/g)].map(([tag]) =>
			Object.fromEntries(
				[...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name, decode(value)])
			)
		);
		return tags.filter(tag => tag.name === key || tag.property === key).map(tag => tag.content);
	}
	async function ready(url) {
		for (let attempt = 0; attempt < 100; attempt++) {
			try {
				const response = await fetch(`${url}/robots.txt`);
				if (response.ok && (await response.text()).includes('Disallow: /')) return;
			} catch {}
			await sleep(100);
		}
		throw new Error(`Server unavailable: ${readFileSync(join(directory, 'frontend.log'), 'utf8')}`);
	}
	function docker(...args) {
		const result = spawnSync('docker', args, { encoding: 'utf8', timeout: 60_000 });
		assert.equal(result.status, 0, result.error?.message ?? result.stderr);
		return result.stdout.toString().trim();
	}

	before(
		async () => {
			directory = mkdtempSync(join(tmpdir(), 'chibisafe-sharing-http-'));
			log = openSync(join(directory, 'frontend.log'), 'a');
			coverBytes = await sharp(readFileSync(new URL('./fixtures/sharing-cover.jpg', import.meta.url)))
				.png()
				.toBuffer();
			videoThumbnail = await sharp({ create: { width: 320, height: 180, channels: 3, background: '#c84030' } })
				.webp()
				.toBuffer();
			async function fixtureResponse(request) {
				const path = new URL(request.url).pathname;
				const identifier = path.split('/').at(-1);
				requests.push({ path, cookie: request.headers.get('cookie') });
				if (path === '/api/v1/settings')
					return Response.json({
						siteName: { value: siteName },
						useMinimalHomepage: { value: minimalist },
						anonymousUploadsEnabled: { value: false }
					});
				if (path.startsWith('/api/v1/folders/public/')) {
					if (path.endsWith('/missing') || (path.endsWith('/revoke') && revoked))
						return Response.json({ message: 'Folder not found' }, { status: 404 });
					if (path.endsWith('/broken'))
						return Response.json({ message: 'Backend temporarily unavailable' }, { status: 503 });
					if (path.endsWith('/files')) return Response.json({ count: 0, results: [] });
					return Response.json({
						...folder,
						isNSFW: path.endsWith('/nsfw'),
						...(path.endsWith('/mutable') ? mutable : {}),
						...(path.endsWith('/localized') ? { name: '京都の思い出 Ελληνικά Москва' } : {}),
						coverImage: path.endsWith('/empty')
							? null
							: path.endsWith('/undimensioned')
								? {
										...folder.coverImage,
										fileMetadata: {
											...folder.coverImage.fileMetadata,
											thumbnailWidth: null,
											thumbnailHeight: null,
											originalWidth: null,
											originalHeight: null
										}
									}
								: path.endsWith('/corrupt')
									? { ...folder.coverImage, identifier: 'corrupt', filename: 'corrupt.png' }
									: identifier?.startsWith('busy')
										? { ...folder.coverImage, identifier, filename: `${identifier}.png` }
										: path.endsWith('/sensitive-cover')
											? { ...folder.coverImage, isNSFW: true }
											: folder.coverImage
					});
				}
				if (path.startsWith('/api/media/video-previews/')) {
					if (path !== '/api/media/video-previews/video.mp4') return new Response(null, { status: 404 });
					return new Response(request.method === 'HEAD' ? null : videoThumbnail, {
						headers: { 'Content-Type': 'image/webp', 'Content-Length': String(videoThumbnail.length) }
					});
				}
				if (path.startsWith('/api/media/')) {
					if (path.includes('busy')) await sleep(800);
					const video = path.endsWith('.mp4') || path.endsWith('.webm');
					const bytes = video
						? Buffer.from('fixture video bytes for transport checks')
						: path.includes('corrupt')
							? coverBytes.subarray(0, 12)
							: coverBytes;
					if (request.headers.get('if-none-match') === '"fixture-media"')
						return new Response(null, {
							status: 304,
							headers: { ETag: '"fixture-media"', 'Content-Security-Policy': 'sandbox' }
						});
					const range = request.headers.has('range');
					return new Response(range ? bytes.subarray(0, 16) : bytes, {
						status: range ? 206 : 200,
						headers: {
							'Content-Type': video ? (path.endsWith('.mp4') ? 'video/mp4' : 'video/webm') : 'image/png',
							'Content-Length': String(range ? 16 : bytes.length),
							'Accept-Ranges': 'bytes',
							ETag: '"fixture-media"',
							'X-Robots-Tag': 'index, follow',
							'Cache-Control': 'public, no-cache, must-revalidate',
							...(range ? { 'Content-Range': `bytes 0-15/${bytes.length}` } : {})
						}
					});
				}
				return Response.json({ message: 'Unexpected fixture request' }, { status: 404 });
			}
			fixture = createServer(async (incoming, outgoing) => {
				try {
					const request = new Request(new URL(incoming.url, 'http://fixture.test'), {
						method: incoming.method,
						headers: incoming.headers
					});
					const response = await fixtureResponse(request);
					outgoing.writeHead(response.status, Object.fromEntries(response.headers));
					outgoing.end(Buffer.from(await response.arrayBuffer()));
				} catch (error) {
					outgoing.writeHead(500);
					outgoing.end(String(error));
				}
			});
			fixture.listen(0, '0.0.0.0');
			await once(fixture, 'listening');
			const fixturePort = fixture.address().port;
			const reservation = createServer();
			reservation.listen(0, '127.0.0.1');
			await once(reservation, 'listening');
			const port = reservation.address().port;
			await new Promise((resolve, reject) => reservation.close(error => (error ? reject(error) : resolve())));
			baseURL = `http://127.0.0.1:${port}`;
			if (process.env.SHARING_FRONTEND_IMAGE) {
				frontendContainer = docker(
					'run',
					'-d',
					'--rm',
					'-p',
					'127.0.0.1::3000',
					'-e',
					`BASE_API_URL=http://host.docker.internal:${fixturePort}`,
					'-e',
					'PUBLIC_ORIGIN=https://vault.test',
					'-e',
					'NITRO_PORT=3000',
					'-e',
					'NITRO_HOST=0.0.0.0',
					'-e',
					'NODE_ENV=production',
					process.env.SHARING_FRONTEND_IMAGE,
					'node',
					'.output/server/index.mjs'
				);
				baseURL = `http://${docker('port', frontendContainer, '3000/tcp')}`;
			} else {
				frontend = spawn(process.execPath, ['.output/server/index.mjs'], {
					env: {
						...process.env,
						BASE_API_URL: `http://127.0.0.1:${fixturePort}`,
						PUBLIC_ORIGIN: 'https://vault.test',
						NITRO_PORT: String(port),
						NITRO_HOST: '0.0.0.0',
						NODE_ENV: 'production'
					},
					stdio: ['ignore', log, log]
				});
				await once(frontend, 'spawn');
			}
			await ready(baseURL);
		},
		{ timeout: 30_000 }
	);

	after(async () => {
		if (frontend && frontend.exitCode === null && frontend.signalCode === null) {
			const exited = once(frontend, 'exit');
			frontend.kill();
			await exited;
		}
		if (frontendContainer) {
			writeFileSync(join(directory, 'frontend.log'), docker('logs', frontendContainer));
			docker('stop', frontendContainer);
		}
		if (fixture) {
			fixture.closeAllConnections();
			await new Promise((resolve, reject) => fixture.close(error => (error ? reject(error) : resolve())));
		}
		if (log !== undefined) closeSync(log);
		if (directory) copyFileSync(join(directory, 'frontend.log'), '/tmp/chibisafe-cards-server.log');
		if (directory) rmSync(directory, { recursive: true, force: true });
	});

	test('homepage cards and wordmark use the configured name and origin in initial HTML', async () => {
		const start = requests.length;
		const response = await fetch(`${baseURL}/?campaign=example`, {
			headers: { 'User-Agent': 'Googlebot', 'X-Forwarded-Host': 'attacker.test' }
		});
		const html = await response.text();
		assert.equal(response.status, 200);
		assert.equal(response.headers.get('x-robots-tag'), 'index, follow, noarchive');
		assert.deepEqual(meta(html, 'og:url'), ['https://vault.test/']);
		assert.deepEqual(meta(html, 'og:site_name'), [siteName]);
		assert.deepEqual(meta(html, 'og:title'), [`${siteName} | A home for your files`]);
		assert.deepEqual(meta(html, 'og:image'), [imageURL('/og/site.png')]);
		assert.ok(html.includes(`aria-label="${siteName} home"`));
		assert.deepEqual(meta(html, 'twitter:card'), ['summary_large_image']);
		assert.deepEqual(meta(html, 'robots'), ['index, follow, noarchive']);
		assert.deepEqual(requests.slice(start), [settingsRequest]);
	});

	test('public folder cards and content are server rendered from one anonymous lookup', async () => {
		const start = requests.length;
		const response = await fetch(`${baseURL}/share/public?campaign=example`, {
			headers: { 'User-Agent': 'Discordbot/2.0' }
		});
		const html = await response.text();
		assert.equal(response.status, 200);
		assert.deepEqual(meta(html, 'og:title'), [`Photos <summer> & friends | ${siteName}`]);
		assert.deepEqual(meta(html, 'og:description'), ['A public collection']);
		assert.deepEqual(meta(html, 'og:url'), ['https://vault.test/share/public']);
		assert.deepEqual(meta(html, 'og:image'), [imageURL('/og/share/public.png')]);
		assert.deepEqual(meta(html, 'og:image:width'), ['1200']);
		assert.deepEqual(meta(html, 'og:image:height'), ['630']);
		assert.deepEqual(meta(html, 'twitter:title'), [`Photos <summer> & friends | ${siteName}`]);
		assert.match(html, /<h1[^>]*>Photos &lt;summer&gt; &amp; friends<\/h1>/);
		assert.deepEqual(requests.slice(start), [settingsRequest, folderRequest]);
	});

	test('renaming the instance refreshes both card images and keeps onboarding names visible', async () => {
		const paths = ['/og/site.png', '/og/share/public.png'];
		const etags = [];
		try {
			for (const path of paths) {
				const response = await fetch(`${baseURL}${path}`);
				assert.equal(response.status, 200);
				const { width, height } = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
				assert.deepEqual([width, height], [1200, 630]);
				etags.push(response.headers.get('etag'));
			}
			siteName = 'change me';
			minimalist = true;
			const html = await (await fetch(baseURL)).text();
			assert.match(html, /change me doesn’t allow anonymous uploads/);
			assert.deepEqual(meta(html, 'og:image'), [imageURL('/og/site.png')]);
			for (const [index, path] of paths.entries()) {
				const response = await fetch(`${baseURL}${path}`, { headers: { 'If-None-Match': etags[index] } });
				assert.equal(response.status, 200);
				assert.notEqual(response.headers.get('etag'), etags[index]);
				await response.arrayBuffer();
			}
			siteName = 'change-me';
			const manifest = await fetch(`${baseURL}/site.webmanifest`);
			assert.equal(manifest.headers.get('content-type'), 'application/manifest+json');
			const { name, short_name } = await manifest.json();
			assert.equal(name, siteName);
			assert.equal(short_name, siteName);
		} finally {
			siteName = defaultSiteName;
			minimalist = false;
		}
	});

	test('v6 album links redirect on the same origin, including social previews and HEAD requests', async () => {
		const start = requests.length;
		for (const [method, path] of [
			['GET', '/a/public?page=2'],
			['HEAD', '/a/public/?page=2']
		]) {
			const response = await fetch(`${baseURL}${path}`, {
				method,
				redirect: 'manual',
				headers: { 'User-Agent': 'Discordbot/2.0' }
			});
			assert.equal(response.status, 308);
			assert.equal(response.headers.get('location'), '/share/public?page=2');
			assert.match(response.headers.get('cache-control') ?? '', /no-store/);
		}
		const invalid = await fetch(`${baseURL}/a/bad.identifier`, { redirect: 'manual' });
		assert.equal(invalid.status, 404);
		assert.equal(requests.length, start);

		const response = await fetch(`${baseURL}/a/public`, { headers: { 'User-Agent': 'Discordbot/2.0' } });
		assert.equal(response.status, 200);
		assert.match(await response.text(), /<h1[^>]*>Photos &lt;summer&gt; &amp; friends<\/h1>/);
		assert.deepEqual(requests.slice(start), [settingsRequest, folderRequest]);
	});

	test('sensitive and empty folders get generated album cards', async () => {
		for (const identifier of ['nsfw', 'empty']) {
			const html = await (await fetch(`${baseURL}/share/${identifier}`)).text();
			assert.deepEqual(meta(html, 'og:image'), [imageURL(`/og/share/${identifier}.png`)]);
			assert.deepEqual(meta(html, 'og:image:width'), ['1200']);
			if (identifier === 'nsfw') assert.match(meta(html, 'og:title')[0], /^\[nsfw\]/);
		}
	});

	test('Discord video requests preserve range and HEAD semantics through clean and legacy media URLs', async () => {
		for (const path of ['/video.mp4', '/api/media/video.mp4', '/thumbnails/video.webm']) {
			for (const method of ['GET', 'HEAD']) {
				const response = await fetch(`${baseURL}${path}`, {
					method,
					headers: { 'User-Agent': 'Discordbot/2.0', Range: 'bytes=0-15' }
				});
				assert.equal(response.status, 206, `${baseURL}${path} ${method}`);
				assert.match(response.headers.get('content-type') ?? '', /^video\//);
				assert.doesNotMatch(response.headers.get('content-security-policy') ?? '', /sandbox/);
				assert.equal(response.headers.get('content-length'), '16');
				assert.match(response.headers.get('content-range') ?? '', /^bytes 0-15\//);
				assert.match(response.headers.get('cache-control') ?? '', /public, no-cache, must-revalidate/);
				assert.equal(response.headers.get('accept-ranges'), 'bytes');
				assert.equal((await response.arrayBuffer()).byteLength, method === 'HEAD' ? 0 : 16);
			}
			const cached = await fetch(`${baseURL}${path}`, {
				headers: { 'User-Agent': 'Discordbot/2.0', 'If-None-Match': '"fixture-media"' }
			});
			assert.equal(cached.status, 304);
			assert.equal(cached.headers.get('content-security-policy'), null);
			assert.equal((await cached.arrayBuffer()).byteLength, 0);
		}
	});

	test('Facebook video previews use the generated still on clean and API media URLs', async () => {
		const start = requests.length;
		const headers = {
			'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
			'X-Forwarded-Host': 'other.test',
			Cookie: 'files.session_token=fixture-admin'
		};
		const previewPath = '/og/video/video.mp4.jpg';
		for (const path of ['/video.mp4', '/api/media/video.mp4']) {
			const page = await fetch(`${baseURL}${path}?campaign=example`, { headers });
			assert.equal(page.status, 200);
			assert.match(page.headers.get('content-type') ?? '', /^text\/html/);
			assert.match(page.headers.get('cache-control') ?? '', /no-store/);
			assert.match(page.headers.get('vary') ?? '', /user-agent/i);
			const html = await page.text();
			assert.deepEqual(meta(html, 'og:url'), [`https://vault.test${path}`]);
			assert.deepEqual(meta(html, 'og:image'), [`https://vault.test${previewPath}`]);
			assert.deepEqual(meta(html, 'og:image:type'), ['image/jpeg']);
			assert.deepEqual(meta(html, 'og:site_name'), [siteName]);
			assert.deepEqual(meta(html, 'og:description'), [`Watch this video on ${siteName}.`]);
			const head = await fetch(`${baseURL}${path}`, { method: 'HEAD', headers });
			assert.equal(head.status, 200);
			assert.equal(head.headers.get('content-type'), page.headers.get('content-type'));
			assert.equal(await head.text(), '');
		}
		const image = await fetch(`${baseURL}${previewPath}`, { headers });
		assert.equal(image.status, 200);
		assert.equal(image.headers.get('content-type'), 'image/jpeg');
		const thumbnail = sharp(Buffer.from(await image.arrayBuffer()));
		const dimensions = await thumbnail.metadata();
		assert.deepEqual([dimensions.format, dimensions.width, dimensions.height], ['jpeg', 640, 360]);
		const { channels } = await thumbnail.stats();
		assert.ok(channels[0].mean > 190 && channels[1].mean < 75 && channels[2].mean < 65);
		assert.deepEqual(
			requests.slice(start).filter(request => request.path !== settingsRequest.path),
			Array.from({ length: 5 }, () => ({ path: '/api/media/video-previews/video.mp4', cookie: null }))
		);
		assert.deepEqual(
			requests.slice(start).filter(request => request.path === settingsRequest.path),
			[settingsRequest, settingsRequest]
		);
	});

	test('video playback and files without an eligible thumbnail keep their media responses', async () => {
		const facebook = { 'User-Agent': 'Facebot' };
		for (const [path, headers, status] of [
			['/video.mp4', { 'User-Agent': 'Mozilla/5.0' }, 200],
			['/video.mp4', { ...facebook, Accept: 'video/mp4' }, 200],
			['/video.mp4', { ...facebook, Accept: 'text/html;q=0, */*' }, 200],
			['/video.mp4', { ...facebook, Range: 'bytes=0-15' }, 206],
			['/video.mp4', { 'If-None-Match': '"fixture-media"' }, 304],
			['/without-still.mp4', facebook, 200]
		]) {
			const response = await fetch(`${baseURL}${path}`, { headers });
			assert.equal(response.status, status);
			assert.match(response.headers.get('vary') ?? '', /user-agent/i);
			if (status !== 304) assert.equal(response.headers.get('content-type'), 'video/mp4');
			await response.arrayBuffer();
		}
		assert.equal((await fetch(`${baseURL}/og/video/without-still.mp4.jpg`, { headers: facebook })).status, 404);
	});

	test('signed-in visitors still produce anonymous public-card lookups', async () => {
		const start = requests.length;
		const response = await fetch(`${baseURL}/share/public`, {
			headers: { Cookie: 'files.session_token=fixture-admin; files.admin_session_token=fixture-backup' }
		});
		assert.equal(response.status, 200);
		assert.deepEqual(
			requests.slice(start).filter(request => [settingsRequest.path, folderRequest.path].includes(request.path)),
			[settingsRequest, folderRequest]
		);
	});

	test('generated cards have fixed dimensions even when source dimensions are unknown', async () => {
		const html = await (await fetch(`${baseURL}/share/undimensioned`)).text();
		assert.deepEqual(meta(html, 'og:image'), [imageURL('/og/share/undimensioned.png')]);
		assert.deepEqual(meta(html, 'og:image:width'), ['1200']);
		assert.deepEqual(meta(html, 'og:image:height'), ['630']);
	});

	test('expired, revoked, and malformed shares are 404 and cannot be indexed', async () => {
		await fetch(`${baseURL}/share/revoke`);
		revoked = true;
		for (const identifier of ['missing', 'revoke', 'bad.identifier']) {
			const response = await fetch(`${baseURL}/share/${identifier}`);
			const html = await response.text();
			assert.equal(response.status, 404, html.slice(0, 200));
			assert.match(response.headers.get('x-robots-tag') ?? '', /noindex/);
			assert.ok(meta(html, 'robots').every(value => value.includes('noindex')));
			assert.match(html, /This link is unavailable or expired/);
		}
		assert.equal((await fetch(`${baseURL}/a/revoke`)).status, 404);
	});

	test('backend failures remain errors rather than empty or indexable folders', async () => {
		const response = await fetch(`${baseURL}/share/broken`);
		assert.equal(response.status, 500);
		assert.match(response.headers.get('x-robots-tag') ?? '', /noindex/);
		assert.match(await response.text(), /Backend temporarily unavailable/);
	});

	test('private pages and direct media are excluded; social card fetches preserve range and cache headers', async () => {
		const login = await fetch(`${baseURL}/auth/login`);
		assert.match(login.headers.get('x-robots-tag') ?? '', /noindex/);
		assert.ok(meta(await login.text(), 'robots').every(value => value.includes('noindex')));
		for (const path of ['/api/media/cover.png', '/cover.png', '/thumbnails/cover.webp']) {
			const media = await fetch(`${baseURL}${path}`, {
				headers: { 'User-Agent': 'Discordbot/2.0', Range: 'bytes=0-15' }
			});
			assert.equal(media.status, 206, path);
			assert.match(media.headers.get('x-robots-tag') ?? '', /noimageindex/, baseURL);
			assert.equal(media.headers.get('cache-control'), 'public, no-cache, must-revalidate');
			assert.match(media.headers.get('content-range') ?? '', /^bytes 0-15\//);
			assert.equal((await media.arrayBuffer()).byteLength, 16);
			const searchMedia = await fetch(`${baseURL}${path}`, {
				headers: { 'User-Agent': 'Googlebot' }
			});
			assert.equal(searchMedia.status, 403, path);
		}
		const privatePreview = await fetch(`${baseURL}/api/v1/folders/public/public`, {
			headers: { 'User-Agent': 'Discordbot' }
		});
		assert.equal(privatePreview.status, 403);
	});

	test(
		'generated album images are anonymous PNGs with revalidated ETags and HEAD support',
		{ timeout: 20_000 },
		async () => {
			const start = requests.length;
			const response = await fetch(`${baseURL}/og/share/public.png`, {
				headers: { 'User-Agent': 'Discordbot', Cookie: 'files.session_token=admin' }
			});
			assert.equal(response.status, 200, await response.clone().text());
			assert.equal(response.headers.get('content-type'), 'image/png');
			assert.equal(response.headers.get('set-cookie'), null);
			assert.match(response.headers.get('x-robots-tag') ?? '', /noimageindex/);
			assert.equal(response.headers.get('cache-control'), 'public, no-cache, must-revalidate');
			const bytes = Buffer.from(await response.arrayBuffer());
			const image = await sharp(bytes).metadata();
			assert.equal(image.width, 1200);
			assert.equal(image.height, 630);
			assert.equal(image.hasAlpha, false);
			assert.ok(requests.slice(start).every(request => request.cookie === null));
			const etag = response.headers.get('etag');
			const beforeCached = requests.length;
			const conditional = await fetch(`${baseURL}/og/share/public.png`, {
				headers: { 'If-None-Match': etag }
			});
			assert.equal(conditional.status, 304);
			assert.equal((await conditional.arrayBuffer()).byteLength, 0);
			assert.deepEqual(
				requests
					.slice(beforeCached)
					.map(request => request.path)
					.sort(),
				[folderRequest.path, settingsRequest.path]
			);
			const head = await fetch(`${baseURL}/og/share/public.png`, { method: 'HEAD' });
			assert.equal(head.status, 200);
			assert.equal(Number(head.headers.get('content-length')), bytes.byteLength);
			assert.equal((await head.arrayBuffer()).byteLength, 0);
		}
	);

	test('NSFW album and cover flags conceal source detail in the returned pixels', { timeout: 20_000 }, async () => {
		async function gradient(identifier) {
			const response = await fetch(`${baseURL}/og/share/${identifier}.png`);
			assert.equal(response.status, 200);
			const { data, info } = await sharp(Buffer.from(await response.arrayBuffer()))
				.extract({ left: 40, top: 40, width: 450, height: 120 })
				.raw()
				.toBuffer({ resolveWithObject: true });
			let edges = 0;
			for (let i = info.channels; i < data.length; i++) edges += Math.abs(data[i] - data[i - info.channels]);
			return edges / data.length;
		}
		const ordinary = await gradient('public');
		assert.ok((await gradient('nsfw')) < ordinary * 0.4);
		assert.ok((await gradient('sensitive-cover')) < ordinary * 0.4);
	});

	test(
		'album edits and warning changes invalidate image content despite a matching old ETag',
		{ timeout: 20_000 },
		async () => {
			const first = await fetch(`${baseURL}/og/share/mutable.png`);
			assert.equal(first.status, 200);
			mutable = { name: 'Changed album title', filesCount: 12345, isNSFW: true };
			const second = await fetch(`${baseURL}/og/share/mutable.png`, {
				headers: { 'If-None-Match': first.headers.get('etag') }
			});
			assert.equal(second.status, 200);
			assert.notEqual(second.headers.get('etag'), first.headers.get('etag'));
		}
	);

	test(
		'unavailable covers use the named no-cover card and multilingual titles render offline',
		{ timeout: 20_000 },
		async () => {
			const empty = await fetch(`${baseURL}/og/share/empty.png`);
			const corrupt = await fetch(`${baseURL}/og/share/corrupt.png`);
			assert.equal(empty.status, 200);
			assert.equal(corrupt.status, 200);
			assert.equal(corrupt.headers.get('etag'), empty.headers.get('etag'));
			const localized = await fetch(`${baseURL}/og/share/localized.png`);
			assert.equal(localized.status, 200, await localized.clone().text());
			const bytes = Buffer.from(await localized.arrayBuffer());
			assert.equal((await sharp(bytes).metadata()).width, 1200);
			writeFileSync('/tmp/chibisafe-sharing-localized.png', bytes);
		}
	);

	test(
		'duplicate renders share work and excess distinct renders receive a retryable response',
		{ timeout: 20_000 },
		async () => {
			const first = fetch(`${baseURL}/og/share/busy1.png`);
			const second = fetch(`${baseURL}/og/share/busy2.png`);
			for (let attempt = 0; attempt < 100; attempt++) {
				if (['busy1', 'busy2'].every(id => requests.some(request => request.path.includes(`thumbnails/${id}`))))
					break;
				await sleep(5);
			}
			const duplicate = fetch(`${baseURL}/og/share/busy1.png`);
			const excess = await fetch(`${baseURL}/og/share/busy3.png`);
			assert.equal(excess.status, 503);
			assert.equal(excess.headers.get('retry-after'), '2');
			for (const response of await Promise.all([first, second, duplicate])) assert.equal(response.status, 200);
			assert.equal(requests.filter(request => request.path.includes('thumbnails/busy1')).length, 1);
			assert.equal((await fetch(`${baseURL}/og/share/busy3.png`)).status, 200);
		}
	);

	test('expired and malformed image links never return cached PNGs or 304 responses', async () => {
		revoked = false;
		const existing = await fetch(`${baseURL}/og/share/revoke.png`);
		assert.equal(existing.status, 200);
		revoked = true;
		for (const identifier of ['revoke', 'missing', 'bad.identifier']) {
			for (const method of ['GET', 'HEAD']) {
				const response = await fetch(`${baseURL}/og/share/${identifier}.png`, {
					method,
					headers: { 'If-None-Match': existing.headers.get('etag') }
				});
				assert.equal(response.status, 404);
				assert.equal(response.headers.get('cache-control'), 'private, no-store');
			}
		}
		const broken = await fetch(`${baseURL}/og/share/broken.png`);
		assert.equal(broken.status, 503);
		assert.equal(broken.headers.get('cache-control'), 'private, no-store');
	});

	test(
		'AI bots receive 403 for pages, media and public assets, and can still read robots.txt',
		{ timeout: 30_000 },
		async () => {
			for (const agent of AI_CRAWLERS) {
				for (const path of [
					'/',
					'/a/public',
					'/share/public',
					'/api/media/cover.png',
					'/cover.png',
					'/thumbnails/cover.webp',
					'/og/site.png',
					'/og/share/public.png'
				]) {
					const response = await fetch(`${baseURL}${path}`, {
						headers: { 'User-Agent': `Mozilla/5.0 ${agent}/1.0` }
					});
					assert.equal(response.status, 403, `${baseURL} ${agent} ${path}`);
					assert.match(response.headers.get('x-robots-tag') ?? '', /noindex/);
				}
			}
			const robots = await fetch(`${baseURL}/robots.txt`, { headers: { 'User-Agent': 'ClaudeBot' } });
			assert.equal(robots.status, 200);
			assert.match(await robots.text(), /User-agent: Google-Extended\nDisallow: \//);
		}
	);
});
