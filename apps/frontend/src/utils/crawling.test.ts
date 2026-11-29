import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AI_CRAWLERS, AI_USE_TOKENS, ROBOTS_TXT, crawlerResponse, denyCrawler } from './crawling';

test('identified AI crawlers cannot fetch pages, media, APIs, or static assets, even with preview identities', () => {
	for (const agent of AI_CRAWLERS) {
		for (const path of [
			'/',
			'/share/public',
			'/api/media/file.png',
			'/file.png',
			'/video.mp4',
			'/api/media/video.webm',
			'/thumbnails/file.webp',
			'/api/v1/settings',
			'/og/site.png',
			'/assets/app.js'
		])
			assert.equal(
				denyCrawler(path, `Mozilla/5.0 ${agent.toLowerCase()}/1.0 Discordbot`),
				true,
				`${agent} ${path}`
			);
		assert.equal(denyCrawler('/robots.txt', agent), false);
	}
});

test('search crawlers can render public pages but cannot fetch files, APIs, or account pages', () => {
	for (const agent of ['Googlebot/2.1', 'bingbot/2.0', 'Applebot/0.1']) {
		for (const path of ['/', '/share/public', '/assets/app.js', '/og/folder.png'])
			assert.equal(denyCrawler(path, agent), false);
		for (const path of [
			'/auth/login',
			'/uploads',
			'/admin/users',
			'/api/v1/folders/public/public',
			'/api/media/file.jpg',
			'/file.jpg',
			'/video.mp4',
			'/api/media/video.webm',
			'/thumbnails/file.webp',
			'/share/public/extra'
		])
			assert.equal(denyCrawler(path, agent), true);
	}
	assert.equal(denyCrawler('/api/media/file.jpg', 'Mozilla/5.0 Safari/605.1.15'), false);
});

test('social preview fetchers get image and video exceptions without access to APIs, archives, or private pages', () => {
	for (const agent of ['Discordbot/2.0', 'Twitterbot/1.0', 'facebookexternalhit/1.1', 'Slack-ImgProxy']) {
		for (const path of [
			'/share/public',
			'/og/nsfw.png',
			'/api/media/file.png',
			'/api/media/thumbnails/video.webp',
			'/file.png',
			'/thumbnails/video.webp',
			'/api/media/video.mp4',
			'/video.mp4',
			'/video.webm',
			'/video.ogv',
			'/video.mov',
			'/video.m4v',
			'/VIDEO.MP4',
			'/api/media/thumbnails/video.webm',
			'/thumbnails/video.webm'
		])
			assert.equal(denyCrawler(path, agent), false);
		for (const path of [
			'/uploads',
			'/auth/login',
			'/api/v1/folders/public/public',
			'/api/media/file.zip',
			'/api/media/file.svg',
			'/file.zip',
			'/file.svg',
			'/file.html',
			'/folder/video.mp4',
			'/video.mp4.html',
			'/video%2Emp4'
		])
			assert.equal(denyCrawler(path, agent), true);
	}
});

test('social preview video GET, HEAD and range requests reach media handlers and robots permits the same formats', () => {
	for (const pathname of ['/jGuvxTZo.mp4', '/api/media/jGuvxTZo.mp4', '/thumbnails/video.webm']) {
		for (const method of ['GET', 'HEAD'])
			assert.equal(
				crawlerResponse(
					new Request(`https://vault.test${pathname}`, {
						method,
						headers: { 'User-Agent': 'Discordbot/2.0', Range: 'bytes=0-15' }
					})
				),
				undefined
			);
	}
	for (const extension of ['mp4', 'webm', 'ogv', 'mov', 'm4v']) {
		assert.ok(ROBOTS_TXT.includes(`Allow: /api/media/*.${extension}$`));
		assert.ok(ROBOTS_TXT.includes(`Allow: /*.${extension}$`));
	}
	assert.ok(ROBOTS_TXT.includes('Allow: /thumbnails/*.webm$'));
	assert.ok(ROBOTS_TXT.includes('Allow: /api/media/thumbnails/*.webm$'));
});

test('AI opt-out instructions remain available and HEAD returns headers without a body', async () => {
	const robots = crawlerResponse(
		new Request('https://vault.test/robots.txt', { headers: { 'User-Agent': 'GPTBot' } })
	);
	assert.ok(robots);
	assert.equal(robots.status, 200);
	assert.match(await robots.text(), /Content-Signal: search=yes, ai-train=no, ai-input=no/);
	for (const token of [...AI_CRAWLERS, ...AI_USE_TOKENS])
		assert.ok(ROBOTS_TXT.includes(`User-agent: ${token}\nDisallow: /`));
	const head = crawlerResponse(
		new Request('https://vault.test/share/public', { method: 'HEAD', headers: { 'User-Agent': 'Claude-User' } })
	);
	assert.equal(head?.status, 403);
	assert.equal(await head?.text(), '');
});
