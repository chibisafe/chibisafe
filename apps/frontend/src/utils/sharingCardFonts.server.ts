import type { Font } from 'satori';

// The same font definitions serve build-time exports, previews, and Nitro's private server assets.
export async function loadSharingFonts(readFont: (filename: string) => Promise<Uint8Array>): Promise<Font[]> {
	const [regular, semibold, fallback, cjk] = await Promise.all(
		['inter-regular.woff', 'inter-semibold.woff', 'noto-sans-regular.ttf', 'noto-sans-cjk-jp.otf'].map(
			async filename => Buffer.from(await readFont(filename))
		)
	);
	return [
		{ name: 'Inter', data: regular, weight: 400, style: 'normal' },
		{ name: 'Inter', data: semibold, weight: 600, style: 'normal' },
		{ name: 'Noto Sans', data: fallback, weight: 400, style: 'normal' },
		{ name: 'Noto Sans CJK JP', data: cjk, weight: 400, style: 'normal' }
	];
}
