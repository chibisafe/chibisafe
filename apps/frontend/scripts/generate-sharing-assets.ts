import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { renderSharingCard } from '../src/utils/sharingCard.server';
import { loadSharingFonts } from '../src/utils/sharingCardFonts.server';

const fonts = await loadSharingFonts(filename =>
	readFile(new URL(`../src/assets/sharing/${filename}`, import.meta.url))
);
await mkdir(new URL('../public/og/', import.meta.url), { recursive: true });
await writeFile(new URL('../public/og/site.png', import.meta.url), await renderSharingCard({ kind: 'site' }, fonts));
