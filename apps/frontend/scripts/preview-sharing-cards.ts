import { mkdir, readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { type SharingCard, renderSharingCard } from '../src/utils/sharingCard.server';
import { loadSharingFonts } from '../src/utils/sharingCardFonts.server';

const destination = new URL('../out/sharing-cards/', import.meta.url);
await mkdir(destination, { recursive: true });
const cover = await readFile(new URL('../tests/fixtures/sharing-cover.jpg', import.meta.url));
const fonts = await loadSharingFonts(filename =>
	readFile(new URL(`../src/assets/sharing/${filename}`, import.meta.url))
);
const scenarios: { filename: string; card: SharingCard }[] = [
	{ filename: 'site', card: { kind: 'site' } },
	{ filename: 'album-no-cover', card: { kind: 'album', name: 'Summer Trip 2024', filesCount: 42 } },
	{ filename: 'album-cover', card: { kind: 'album', name: 'Japan 2024', filesCount: 128, cover } },
	{
		filename: 'album-nsfw',
		card: { kind: 'album', name: 'Late Night', filesCount: 56, isNSFW: true, cover }
	},
	{
		filename: 'album-long-name',
		card: {
			kind: 'album',
			name: 'The very long summer album name that should wrap neatly and eventually truncate',
			filesCount: 12345,
			cover
		}
	},
	{ filename: 'album-empty-nsfw', card: { kind: 'album', name: 'Private collection', filesCount: 0, isNSFW: true } }
];

const previews: Buffer[] = [];
for (const { filename, card } of scenarios) {
	const png = await renderSharingCard(card, fonts, 'chibisafe');
	await writeFile(new URL(`${filename}.png`, destination), png);
	if (previews.length < 4) previews.push(await sharp(png).resize(720, 378).toBuffer());
	console.log(`${filename}: ${png.byteLength} bytes`);
}
const grid = await sharp({ create: { width: 1496, height: 812, channels: 3, background: '#11161e' } })
	.composite(
		previews.map((input, index) => ({ input, left: 20 + (index % 2) * 736, top: 20 + Math.floor(index / 2) * 394 }))
	)
	.png()
	.toBuffer();
await writeFile(new URL('grid.png', destination), grid);
