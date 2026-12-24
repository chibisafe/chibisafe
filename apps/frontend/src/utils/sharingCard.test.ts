import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import sharp from 'sharp';
import { SHARING_CARD_SIZE, renderSharingCard } from './sharingCard.server';
import { loadSharingFonts } from './sharingCardFonts.server';

const fontsPromise = loadSharingFonts(filename => readFile(new URL(`../assets/sharing/${filename}`, import.meta.url)));

async function measureTitleBounds(png: Buffer) {
	const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
	let minX = info.width;
	let maxX = -1;
	let minY = info.height;
	let maxY = -1;

	// Scan the title band between the centered logo and the dimmer (#a5afc0) subtitle.
	for (let y = 340; y < 535; y++) {
		for (let x = 20; x < info.width - 20; x++) {
			const i = (y * info.width + x) * info.channels;
			if (data[i] > 210 && data[i + 1] > 210 && data[i + 2] > 210) {
				if (x < minX) minX = x;
				if (x > maxX) maxX = x;
				if (y < minY) minY = y;
				if (y > maxY) maxY = y;
			}
		}
	}

	assert.ok(maxX > minX, 'expected visible site name pixels in the title band');
	return { minX, maxX, centerX: (minX + maxX) / 2, height: maxY - minY };
}

test('site sharing card centers short site names and still clamps long names to two lines', async () => {
	const fonts = await fontsPromise;
	const expectedCenter = SHARING_CARD_SIZE.width / 2;

	for (const name of ['chibisafe', 'drop!']) {
		const png = await renderSharingCard({ kind: 'site' }, fonts, name);
		const bounds = await measureTitleBounds(png);
		assert.ok(
			Math.abs(bounds.centerX - expectedCenter) <= 25,
			`expected "${name}" to be centered near ${expectedCenter}, got ${bounds.centerX} (${bounds.minX}..${bounds.maxX})`
		);
	}

	const clamped = await renderSharingCard(
		{ kind: 'site' },
		fonts,
		'A very long self-hosted file vault instance name that exceeds two lines and must truncate'
	);
	const clampedBounds = await measureTitleBounds(clamped);
	assert.ok(clampedBounds.height <= 170, `expected 2-line clamp height <= 170px, got ${clampedBounds.height}px`);
});
