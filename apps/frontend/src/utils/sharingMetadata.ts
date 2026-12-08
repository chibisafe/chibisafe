import type { paths } from '@/utils/openapiSchema';

export type PublicFolder =
	paths['/api/v1/folders/public/{shareIdentifier}']['get']['responses'][200]['content']['application/json'];
type SharingImage = { url: string; type: string; alt: string; width?: number; height?: number };

export function siteSharingImage(origin: string, siteName: string, version: string): SharingImage {
	return {
		url: new URL(`/og/site.png?v=${version}`, origin).href,
		width: 1200,
		height: 630,
		type: 'image/png',
		alt: `${siteName}: your files, your space`
	};
}

export function folderSharingImage(
	folder: PublicFolder,
	shareIdentifier: string,
	origin: string,
	version: string
): SharingImage {
	return {
		url: new URL(`/og/share/${encodeURIComponent(shareIdentifier)}.png?v=${version}`, origin).href,
		width: 1200,
		height: 630,
		type: 'image/png',
		alt: `${folder.isNSFW || folder.coverImage?.isNSFW ? 'NSFW album: ' : 'Album: '}${folder.name}, ${folder.filesCount} ${folder.filesCount === 1 ? 'file' : 'files'}`
	};
}

export function sharingMetadata({
	siteName,
	title,
	description = `Your files, in a place of your own. Upload, organize, and share with ${siteName}, an open-source, self-hosted file vault.`,
	url,
	image
}: { siteName: string; title: string; description?: string; url: string; image: SharingImage }) {
	return {
		meta: [
			{ title },
			{ name: 'description', content: description },
			{ property: 'og:type', content: 'website' },
			{ property: 'og:locale', content: 'en_US' },
			{ property: 'og:site_name', content: siteName },
			{ property: 'og:title', content: title },
			{ property: 'og:description', content: description },
			{ property: 'og:url', content: url },
			{ property: 'og:image', content: image.url },
			{ property: 'og:image:type', content: image.type },
			{ property: 'og:image:alt', content: image.alt },
			...(image.width ? [{ property: 'og:image:width', content: String(image.width) }] : []),
			...(image.height ? [{ property: 'og:image:height', content: String(image.height) }] : []),
			{ name: 'twitter:card', content: 'summary_large_image' },
			{ name: 'twitter:title', content: title },
			{ name: 'twitter:description', content: description },
			{ name: 'twitter:image', content: image.url },
			{ name: 'twitter:image:alt', content: image.alt }
		],
		links: [{ rel: 'canonical', href: url }]
	};
}
