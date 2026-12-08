import { loadPublicSiteSettings } from '@/lib/publicSiteSettings.server';
import { FACEBOOK_PREVIEW_CRAWLERS } from '@/utils/crawling';
import { publicVideoFilename } from '@/utils/publicMedia';
import { fetchSharingCover } from '@/utils/sharingCover.server';
import { sharingMetadata } from '@/utils/sharingMetadata';
import { renderToStaticMarkup } from 'react-dom/server';

const facebookCrawler = new RegExp(FACEBOOK_PREVIEW_CRAWLERS.join('|'), 'i');
const previewWidth = 640;
const previewHeight = 360;
const cacheControl = 'private, no-store';

function acceptsHTML(accept: string | null): boolean {
	const ranges = (accept ?? '*/*')
		.toLowerCase()
		.split(',')
		.map(range => range.split(';').map(part => part.trim()));
	for (const type of ['text/html', 'text/*', '*/*']) {
		const range = ranges.find(([mediaType]) => mediaType === type);
		if (range) return !range.some(part => /^q\s*=\s*0(?:\.0*)?$/.test(part));
	}
	return false;
}

function thumbnailURL(filename: string): URL {
	return new URL(`/api/media/video-previews/${filename}`, process.env.BASE_API_URL);
}

function thumbnailSignal(request: Request): AbortSignal {
	return AbortSignal.any([request.signal, AbortSignal.timeout(5_000)]);
}

async function hasThumbnail(request: Request, filename: string): Promise<boolean> {
	try {
		const response = await fetch(thumbnailURL(filename), {
			method: 'HEAD',
			redirect: 'manual',
			signal: thumbnailSignal(request)
		});
		return (
			response.ok &&
			response.headers.get('content-type') === 'image/webp' &&
			response.headers.get('content-length') !== '0'
		);
	} catch {
		return false;
	}
}

export async function videoSharingResponse(request: Request): Promise<Response | undefined> {
	if (request.method !== 'GET' && request.method !== 'HEAD') return;
	if (!facebookCrawler.test(request.headers.get('user-agent') ?? '') || request.headers.has('range')) return;
	const url = new URL(request.url);
	const filename = publicVideoFilename(url.pathname);
	if (!filename || url.searchParams.has('preview') || !acceptsHTML(request.headers.get('accept'))) return;
	if (!(await hasThumbnail(request, filename))) return;

	const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': cacheControl };
	if (request.method === 'HEAD') return new Response(null, { headers });

	const canonical = new URL(url.pathname, url.origin).href;
	const { siteName } = await loadPublicSiteSettings(request.signal);
	const description = `Watch this video on ${siteName}.`;
	const { meta, links } = sharingMetadata({
		siteName,
		title: filename,
		description,
		url: canonical,
		image: {
			url: new URL(`/og/video/${filename}.jpg`, url.origin).href,
			type: 'image/jpeg',
			alt: `Thumbnail for ${filename}`,
			width: previewWidth,
			height: previewHeight
		}
	});
	const html = renderToStaticMarkup(
		<html lang="en">
			<head>
				<meta charSet="utf-8" />
				{meta.map(tag => {
					if ('title' in tag) return <title key="title">{tag.title}</title>;
					if ('property' in tag)
						return <meta key={tag.property} property={tag.property} content={tag.content} />;
					return <meta key={tag.name} name={tag.name} content={tag.content} />;
				})}
				{links.map(link => (
					<link key={link.rel} rel={link.rel} href={link.href} />
				))}
			</head>
			<body>
				<a href={canonical}>{filename}</a>
			</body>
		</html>
	);
	return new Response(`<!doctype html>${html}`, { headers });
}

export async function videoSharingImageResponse(request: Request): Promise<Response> {
	const pathname = new URL(request.url).pathname;
	const suffix = pathname.match(/^\/og\/video\/([A-Za-z0-9_-]+\.[A-Za-z0-9]+)\.jpg$/)?.[1];
	const filename = suffix && publicVideoFilename(`/${suffix}`);
	const headers = {
		'Content-Type': 'image/jpeg',
		'Cache-Control': cacheControl,
		'X-Content-Type-Options': 'nosniff'
	};
	const unavailable = new Response(null, { status: 404, headers: { 'Cache-Control': cacheControl } });
	if (!filename) return unavailable;
	if (request.method === 'HEAD')
		return (await hasThumbnail(request, filename)) ? new Response(null, { headers }) : unavailable;

	try {
		const cover = await fetchSharingCover([thumbnailURL(filename)], thumbnailSignal(request));
		if (!cover) return unavailable;
		// Meta's Open Graph image formats include JPEG. Pad the still to preserve its aspect ratio.
		const { default: sharp } = await import('sharp');
		const jpeg = await sharp(cover, { limitInputPixels: 1_000_000 })
			.resize(previewWidth, previewHeight, { fit: 'contain', background: '#000' })
			.jpeg()
			.toBuffer();
		return new Response(new Uint8Array(jpeg), { headers });
	} catch {
		return unavailable;
	}
}
