import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { encodeBrandingImage } from './branding.server';

test('backgrounds preserve GIF frames, delays and looping when converting to WebP', async () => {
	const width = 32;
	const pageHeight = 16;
	const frameLength = width * pageHeight * 3;
	const frames = Buffer.concat([Buffer.alloc(frameLength, 24), Buffer.alloc(frameLength, 220)]);
	const gif = await sharp(frames, { raw: { width, height: pageHeight * 2, channels: 3, pageHeight } })
		.gif({ delay: [80, 140], loop: 0 })
		.toBuffer();
	const bytes = Uint8Array.from(gif).buffer;
	const output = await encodeBrandingImage('background', bytes);
	assert.ok(output);
	const metadata = await sharp(output, { animated: true }).metadata();
	assert.equal(metadata.format, 'webp');
	assert.equal(metadata.pages, 2);
	assert.equal(metadata.pageHeight, pageHeight);
	assert.equal(metadata.loop, 0);
	assert.deepEqual(metadata.delay, [80, 140]);
	assert.equal(await encodeBrandingImage('logo', bytes), null);
});

test('backgrounds validate the actual image format and bound the output dimensions', async () => {
	const jpeg = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#472f6e' } })
		.jpeg()
		.toBuffer();
	const output = await encodeBrandingImage('background', Uint8Array.from(jpeg).buffer);
	assert.ok(output);
	const { format, width, height } = await sharp(output).metadata();
	assert.deepEqual({ format, width, height }, { format: 'webp', width: 2560, height: 1280 });
	assert.equal(await encodeBrandingImage('background', new TextEncoder().encode('<svg/>').buffer), null);
});
