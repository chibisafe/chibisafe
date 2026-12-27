// Vite imports this module before its source alias is configured.
import { PREVIEW_IMAGE_EXTENSIONS, PREVIEW_VIDEO_EXTENSIONS } from './publicMedia';
import { legacyShareTarget } from './publicSharePath';

// Google/Apple Extended are robots-only controls, not separate HTTP identities.
export const AI_CRAWLERS = [
	'GPTBot',
	'OAI-SearchBot',
	'OAI-AdsBot',
	'ChatGPT-User',
	'ClaudeBot',
	'Claude-SearchBot',
	'Claude-User',
	'anthropic-ai',
	'PerplexityBot',
	'Perplexity-User',
	'Amazonbot',
	'Bytespider',
	'CCBot',
	'meta-externalagent',
	'meta-externalfetcher',
	'FacebookBot',
	'cohere-ai',
	'cohere-training-data-crawler',
	'Ai2Bot',
	'Diffbot',
	'DuckAssistBot',
	'YouBot',
	'Timpibot',
	'VelenPublicWebCrawler',
	'Webzio-Extended',
	'Google-CloudVertexBot',
	'GoogleOther',
	'MistralAI-User',
	'MistralAI-Index',
	'MistralAI-Training'
] as const;

export const AI_USE_TOKENS = ['Google-Extended', 'Applebot-Extended'] as const;
export const SEARCH_CRAWLERS = [
	'Googlebot',
	'bingbot',
	'BingPreview',
	'Applebot',
	'DuckDuckBot',
	'Baiduspider',
	'YandexBot',
	'PetalBot'
] as const;
export const FACEBOOK_PREVIEW_CRAWLERS = ['facebookexternalhit', 'Facebot'] as const;
export const PREVIEW_CRAWLERS = [
	'Discordbot',
	'Twitterbot',
	...FACEBOOK_PREVIEW_CRAWLERS,
	'Slackbot',
	'Slack-ImgProxy',
	'LinkedInBot',
	'TelegramBot',
	'WhatsApp'
] as const;

export const NO_INDEX = 'noindex, nofollow, noarchive, nosnippet, noimageindex';
// Bing's noarchive opt-out also excludes content from its generative AI use.
export const PUBLIC_INDEX = 'index, follow, noarchive';
export const AI_CONTENT_SIGNAL = 'ai-train=no, ai-input=no';
export const PUBLIC_PAGE_PATTERN = '^/(?:$|share/[A-Za-z0-9_-]+/?$)';
export const RENDER_ASSET_PATTERN =
	'^/(?:assets/|og/|branding/(?:logo|background)$|favicon[^/]*$|apple-touch-icon\\.png$|android-chrome-[^/]+\\.png$|site\\.webmanifest$)';
const PREVIEW_FILE_EXTENSIONS = [...PREVIEW_IMAGE_EXTENSIONS, ...PREVIEW_VIDEO_EXTENSIONS];
const PREVIEW_THUMBNAIL_EXTENSIONS = ['webp', 'webm'];
export const PREVIEW_MEDIA_PATTERN = `^/(?:api/media/)?(?:thumbnails/[A-Za-z0-9_-]+\\.(?:${PREVIEW_THUMBNAIL_EXTENSIONS.join('|')})|[A-Za-z0-9_-]+\\.(?:${PREVIEW_FILE_EXTENSIONS.join('|')}))$`;

const ai = new RegExp(AI_CRAWLERS.join('|'), 'i');
const search = new RegExp(SEARCH_CRAWLERS.join('|'), 'i');
const preview = new RegExp(PREVIEW_CRAWLERS.join('|'), 'i');
const publicPage = new RegExp(PUBLIC_PAGE_PATTERN);
const renderAsset = new RegExp(RENDER_ASSET_PATTERN);
const previewMedia = new RegExp(PREVIEW_MEDIA_PATTERN, 'i');

export function isPublicPage(pathname: string): boolean {
	return publicPage.test(pathname) || legacyShareTarget(pathname) !== undefined;
}

export function denyCrawler(pathname: string, userAgent: string): boolean {
	// Crawlers must be able to read their opt-out instructions.
	if (pathname === '/robots.txt') return false;
	if (ai.test(userAgent)) return true;
	if (preview.test(userAgent))
		return !isPublicPage(pathname) && !renderAsset.test(pathname) && !previewMedia.test(pathname);
	return search.test(userAgent) && !isPublicPage(pathname) && !renderAsset.test(pathname);
}

const publicRules = [
	'Disallow: /',
	'Allow: /$',
	'Allow: /?*',
	'Allow: /share/',
	'Allow: /a/',
	'Allow: /assets/',
	'Allow: /branding/background',
	'Allow: /branding/logo',
	'Allow: /og/',
	'Allow: /favicon',
	'Allow: /apple-touch-icon.png',
	'Allow: /android-chrome-',
	'Allow: /site.webmanifest'
];

export const ROBOTS_TXT = [
	'# Only the homepage and public shares are crawlable pages. Assets below support rendering and cards.',
	'User-agent: *',
	`Content-Signal: search=yes, ${AI_CONTENT_SIGNAL}`,
	...publicRules,
	'',
	'# Preview fetchers may retrieve images and videos for embeds, but may not crawl APIs or private pages.',
	...PREVIEW_CRAWLERS.map(token => `User-agent: ${token}`),
	...publicRules,
	...PREVIEW_THUMBNAIL_EXTENSIONS.flatMap(extension => [
		`Allow: /api/media/thumbnails/*.${extension}$`,
		`Allow: /thumbnails/*.${extension}$`
	]),
	...PREVIEW_FILE_EXTENSIONS.flatMap(extension => [`Allow: /api/media/*.${extension}$`, `Allow: /*.${extension}$`]),
	'',
	'# No AI training, AI search, or user-directed AI retrieval.',
	...[...AI_CRAWLERS, ...AI_USE_TOKENS].flatMap(token => [`User-agent: ${token}`, 'Disallow: /', '']),
	''
].join('\n');

export function crawlerResponse(request: Request): Response | undefined {
	const pathname = new URL(request.url).pathname;
	if (pathname === '/robots.txt' && ['GET', 'HEAD'].includes(request.method))
		return new Response(request.method === 'HEAD' ? null : ROBOTS_TXT, {
			headers: {
				'Content-Type': 'text/plain; charset=utf-8',
				'Cache-Control': 'public, max-age=300',
				'X-Robots-Tag': NO_INDEX,
				'Content-Signal': AI_CONTENT_SIGNAL
			}
		});
	if (denyCrawler(pathname, request.headers.get('user-agent') ?? ''))
		return new Response(request.method === 'HEAD' ? null : 'Crawler access denied.', {
			status: 403,
			headers: {
				'Cache-Control': 'private, no-store',
				'X-Robots-Tag': NO_INDEX,
				'Content-Signal': AI_CONTENT_SIGNAL
			}
		});
}

export function crawlHeaders(pathname: string, status: number): Record<string, string> {
	return {
		'Content-Signal': AI_CONTENT_SIGNAL,
		'X-Robots-Tag': isPublicPage(pathname) && status < 400 ? PUBLIC_INDEX : NO_INDEX
	};
}
