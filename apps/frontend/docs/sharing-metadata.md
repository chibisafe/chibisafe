# Sharing metadata and crawler controls

## Public cards

The homepage and `/share/$shareIdentifier` return Open Graph and Twitter large-image metadata in the initial server-rendered HTML. Public heads include the document title/description, site name, website type, locale, absolute page/image URLs, image MIME type and alt text, available image dimensions, and a canonical URL without tracking parameters. Private routes inherit a generic branded card and default to `noindex`.

The site name and description are static in `src/utils/sharingMetadata.ts`. The site origin uses the deployment's `PUBLIC_ORIGIN` through the existing validated public-request handling, falling back to the runtime request origin when unconfigured. It does not read backend `siteName` or `siteUrl` settings. Origin data is hydrated and reused during client navigation.

The approved concept is implemented with four 1200 × 630 layouts: homepage, album without a cover, album with a cover, and a sensitive album with a concealed cover. The homepage keeps the vault illustration, atmospheric background, and "Your files, your space" tagline. Album cards include their name, file count, and a small chibisafe wordmark. The concept's "Share · Organize · Keep safe" footer is omitted. Favicons and touch/application icons remain copied from the original frontend.

The homepage image is static at `/og/site.png?v=2`. `pnpm run build` regenerates `public/og/site.png` with `scripts/generate-sharing-assets.ts` before Vite runs. Album OG/Twitter images use `/og/share/<identifier>.png?v=2`; this anonymous GET/HEAD endpoint reads the current public folder metadata and returns a flattened PNG. All cards advertise fixed dimensions, independently of source-cover dimensions. Private page fallback metadata uses the same homepage artwork.

The share loader retrieves `GET /api/v1/folders/public/{shareIdentifier}` through a validated Start server function and hydrates the same query used by the page. This lookup is anonymous even when the visitor is signed in, and does not accept session-cookie rotation. Each visit revalidates public metadata so revocation and expiry are not hidden by a stale library cache. Missing, expired, revoked, and malformed identifiers return HTTP 404 with an unavailable-link message. Backend failures use the route's retry/error flow. File pagination remains a separate browser query.

Folder names and descriptions override the site metadata. NSFW folders retain the `[nsfw]` title prefix. Album and cover NSFW flags both control image concealment and image alt text. The backend chooses covers randomly, so separate HTML and image requests can select different covers, as approved. Every image request applies warning flags from its own fresh public response; it cannot select an arbitrary file through query parameters.

## Rendering and cover delivery

`src/utils/sharingCard.server.tsx` is the shared Satori/Sharp renderer. Soft lighting and faint texture are generated from SVG; the existing vault illustration and Lucide icons are reused. Names clamp to two lines, and counts use singular/plural formatting and thousands separators. The renderer receives bytes and font data explicitly, never remote URLs.

Inter regular/semibold WOFF, Noto Sans, and Noto Sans CJK JP fonts are bundled with their OFL licenses in `src/assets/sharing/`. The latter two provide fallback glyphs for extended Latin, Greek, Cyrillic, Japanese, Chinese, and Korean. This does not promise every script or emoji. Fonts are loaded once from Nitro's private `assets:sharing` storage, with no runtime font requests or dependence on system fonts. The full CJK font adds about 16 MB of source data. Preview/build scripts load exactly the same files directly from disk.

Covers prefer the backend's static WebP thumbnail and retain its version token. Missing thumbnails can fall back to an ordinary raster original, including when thumbnail generation is disabled. Videos without usable thumbnails, active SVGs, missing covers, corrupt images, and unsupported sources use the named no-cover card. Covers are cropped to the left panel and honor EXIF orientation. Sensitive covers are reduced to a small pixel grid, enlarged, blurred, and darkened before embedding. Only the final flattened PNG is returned; the source cover is never an OG image URL. The red NSFW indicator also appears when there is no cover.

`sharingCover.server.ts` constructs candidates only from the backend public response and the deployment's configured `VITE_BASE_API_URL`, resolving relative media bases against `BASE_API_URL`. It never fetches the public frontend origin just to proxy media back to the backend. No visitor cookies, authorization headers, or arbitrary client URLs are forwarded. Redirects are refused. MIME and raster signatures are checked, media responses are limited to 8 MiB even without Content-Length, decoding is capped at 16 million pixels, and cover retrieval has a five-second budget. The metadata lookup has its own five-second timeout. A source failure falls back to the no-cover card; backend or renderer failures return HTTP 503 with no-store and Retry-After.

## Caching and packaging

Every image request, including HEAD and conditional requests, reloads public metadata before checking the image cache. Expired/revoked links return HTTP 404 with no-store even if a card was previously cached or the request sends an old ETag. Metadata edits and warning changes select a new cache entry immediately.

Rendered images have a 60-second process-local cache, keyed by the visible album data, warning flags, selected cover/version, media location, and template version. It is bounded to 32 entries and 24 MiB. Concurrent requests for the same composition share work. At most two distinct compositions fetch/decode/render simultaneously; additional cache misses return a retryable 503 instead of accumulating an unbounded queue. There is no distributed cache requirement.

Image responses use `public, no-cache, must-revalidate` and content-derived ETags. Conditional requests can return 304 only after the public lookup succeeds. HEAD sends the same metadata/content length without the PNG body. Social platforms may maintain their own embed caches, so origin revalidation cannot recall an image already stored by a platform.

Vite/Nitro registers the fonts as private server assets. Dependency tracing includes Sharp, its platform-specific `@img` packages, and the complete HarfBuzz package. HarfBuzz must retain its companion `hb.wasm`; bundling its JavaScript into another directory breaks production rendering even when local previews work. Server-only rendering dependencies stay out of the browser bundle and load lazily on the first image request, rather than ordinary page startup.

Run `pnpm run preview:sharing-cards` to regenerate the review images in `docs/previews/sharing/`. The four main layouts are combined into `grid.png`; long-name and empty-sensitive-album examples are generated separately. The sample Fuji photograph is a safe image deliberately reused in the sensitive example to demonstrate concealment. Its source is [the Unsplash image](https://images.unsplash.com/photo-1490806843957-31f4c9a91c65), saved in `tests/fixtures/sharing-cover.jpg`; it is preview/test input and never an album fallback.

The old configurable site description, custom logo/background, and Twitter attribution have no current backend equivalents and remain deferred. Public snippets and standalone HTML file/video viewers are outside this change. Direct file URLs remain raw media.

## Crawl and indexing policy

Only successful homepage and public-share pages may be indexed. Auth, dashboard, account, administration, API/server-function responses, error pages, direct files, thumbnails, and static assets receive restrictive `X-Robots-Tag` headers. Private HTML also inherits a restrictive robots meta tag. Public HTML uses `index, follow, noarchive`; `noarchive` also expresses Bing's documented generative-AI opt-out.

`/robots.txt` denies all paths by default, with exceptions for the homepage and public shares. Styles/scripts, icons, and branded card images have narrow rendering exceptions; these are resources rather than indexable pages. Named social preview fetchers can additionally retrieve raster originals, MP4/WebM/OGV/MOV/M4V videos, and WebP/WebM thumbnails for embeds. Both clean media URLs and legacy `/api/media/*` URLs support GET, HEAD, and byte-range requests. They cannot retrieve account pages, JSON APIs, ZIPs, or active SVG through this exception. Search and AI crawlers remain denied access to uploaded media.

The preview file and thumbnail extension lists define both the application's HTTP allowlist and robots.txt rules. Native audio/video playback policy is described in [Media containment](security-hardening.md#media-containment). Social preview permissions permit fetching public media; actual embeds still depend on the service's supported codecs, size limits, and cached results. After deployment, invalidate stale media/robots responses at any CDN and reload an existing failed embed if the service cached the denial.

AI training, AI search, and user-directed AI retrieval identities receive explicit `Disallow: /` groups. This includes OpenAI, Anthropic, Perplexity, Mistral, Meta, Common Crawl, Amazon, and additional known crawlers listed in `src/utils/crawling.ts`. Google-Extended and Applebot-Extended are robots-only usage controls, since they share normal search HTTP identities. `Content-Signal: ai-train=no, ai-input=no` is an additional voluntary usage restriction in robots.txt and response headers.

Identified AI crawler requests receive HTTP 403, including requests for public pages and static/media assets. Identified search and social crawlers receive 403 outside their respective exceptions. Crawlers can always read robots.txt to discover their opt-out instructions. Ordinary browsers and file consumers retain access under the existing backend authorization rules.

Enforcement covers every application entry point:

- `src/server.ts` handles Start requests; `securityHeaders.server.ts` protects their responses.
- `crawlerPlugin.server.ts` wraps Nitro's entire fetch handler, including static assets. Nitro route middleware runs too late for static files.
- Vite development middleware applies the same denial policy before serving development assets.
- The frontend proxies every API and media request, so Nitro also enforces the policy on backend responses. Both clean media paths and legacy `/api/media/*` URLs retain the same crawler exceptions and indexing restrictions.

Crawler enforcement lives in the application and needs no generated proxy policy. Docker images contain the application services only. Deployment owners choose and configure their external reverse proxy, including any additional edge crawler controls.

## Deployment and limits

User-agent strings can be spoofed. Robots.txt, indexing directives, and content signals depend on crawler cooperation, so these controls cannot exclude undeclared scrapers that impersonate browsers. They do not retroactively remove cached embeds or previously collected data.

Separate media/CDN origins and a separately exposed backend need the same policy at their own edge and their own robots.txt. A CDN serving cached content before reaching the application needs crawler denial at that CDN too. No external CDN/WAF settings were changed. If Cloudflare managed robots.txt is enabled, inspect the combined response: a prepended global `Allow: /` must not undo this site's default-deny policy.

Public shares are deliberately crawlable/indexable at the owner's request. No sitemap enumerates share identifiers.

## Validation

Unit tests cover crawler classes, image/video exceptions, robots availability, album image metadata, trusted cover selection, anonymous media fetching, redirect/MIME/signature/size/time restrictions, and indexing/cache/range headers.

The HTTP suite starts an isolated fixture backend and production frontend. It verifies initial HTML without JavaScript, anonymous single-fetch share loading, generated PNG dimensions, anonymous image lookups, source concealment in decoded pixels, ETags/HEAD, revocation after caching, album edits, multilingual titles, corrupt-source fallback, concurrency limits, raw-media range/cache preservation, and denial of every configured AI identity:

```sh
VITE_BASE_API_URL= pnpm run build
SHARING_HTTP_TEST=1 pnpm exec node --import=tsx --test tests/sharing-http.test.mjs
```

Set `SHARING_FRONTEND_IMAGE=<local-image>` to run that suite against a separately built Linux frontend runtime image instead of the host Node process. The image must contain `.output` in its working directory and support `node .output/server/index.mjs`; the fixture backend is reached through `host.docker.internal`. Test containers and fixture servers are cleaned up after the suite.

The Docker split corrected the `src/store/FilesMasonry.ts` versus lowercase-import mismatch in callers. The repository typecheck now passes. The full Biome check still reports the existing `SidebarTools.tsx` formatting issue.

## References

- [Open Graph specification](https://ogp.me/)
- [OpenAI crawler identities and opt-outs](https://developers.openai.com/api/docs/bots)
- [Anthropic crawler identities and opt-outs](https://privacy.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler)
- [Perplexity crawlers](https://docs.perplexity.ai/docs/resources/perplexity-crawlers)
- [Mistral crawlers](https://docs.mistral.ai/robots)
- [Google crawler and Extended usage controls](https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers)
- [Applebot and Applebot-Extended](https://support.apple.com/en-us/119829)
- [Bing's noarchive AI-use control](https://blogs.bing.com/webmaster/2023/9/Announcing-new-options-for-webmasters-to-control-usage-of-their-content-in-Bing-Chat/)
- [Cloudflare's managed robots.txt and content signals](https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/)
- [Google indexing directives](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag)

- [Satori rendering and supported layouts](https://github.com/vercel/satori)
- [Sharp installation and platform packages](https://sharp.pixelplumbing.com/install/)
- [Nitro server assets](https://nitro.build/docs/assets)
