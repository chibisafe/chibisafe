import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;

test(
	'upload rows show local media previews and file icons before server acknowledgement',
	{ skip: !baseURL || !playwrightModule, timeout: 30000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		const gate = Promise.withResolvers();
		try {
			const context = await browser.newContext();
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			const page = await context.newPage();
			page.setDefaultTimeout(8000);
			await page.route('**/api/v1/upload-sessions', async route => {
				await gate.promise;
				await route.abort();
			});
			await page.goto(baseURL);
			const picker = page.waitForEvent('filechooser');
			await page.getByRole('button', { name: 'Choose files' }).click();
			const fixture = async (name, mimeType) => ({
				name,
				mimeType,
				buffer: await readFile(new URL(`./fixtures/${name}`, import.meta.url))
			});
			const audio = await fixture('upload-cover.mp3', 'audio/mpeg');
			await (await picker).setFiles([
				await fixture('gallery-thumbnail.webp', 'image/webp'),
				await fixture('gallery-preview.webm', 'video/webm'),
				audio,
				// Remove the ID3 tag to exercise the same audio without the picture.
				{
					...audio,
					name: 'no-cover.mp3',
					buffer: audio.buffer.subarray(
						10 + audio.buffer.subarray(6, 10).reduce((size, part) => size * 128 + part, 0)
					)
				},
				{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') },
				{ name: 'broken.mp4', mimeType: 'video/mp4', buffer: Buffer.from('bad video') },
				await fixture('gallery-thumbnail.webp', 'image/webp')
			]);
			const queue = page.getByRole('region', { name: 'Upload queue' });
			await queue.getByRole('button', { name: /Expand uploads/ }).click();
			const rows = queue.locator('.upload-file-row');
			await rows.nth(6).locator('img').waitFor();
			for (const index of [0, 1, 2, 6]) {
				const dimensions = await rows
					.nth(index)
					.locator('img')
					.evaluate(async img => {
						await img.decode();
						return [img.naturalWidth, img.naturalHeight];
					});
				assert.deepEqual(dimensions, [96, 96]);
			}
			for (const [index, icon] of [
				[3, 'audio'],
				[4, 'text'],
				[5, 'video']
			]) {
				await rows.nth(index).locator(`.thumb .lucide-file-${icon}`).waitFor();
			}
		} finally {
			gate.resolve();
			await browser.close();
		}
	}
);
