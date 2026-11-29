# Homepage and library overview

The public `/` route introduces chibisafe as an open-source, self-hosted file vault. The hero uses the chibisafe logo over a soft radial glow, with copy inspired by the original file-vault slogan. Six feature blurbs cover uploading, organization, sharing, chunked uploads, self hosting with Docker, and user management. A dedicated open-source section links to the project; the footer credits Pitu and Crawl and links to GitHub, Discord, and Patreon. Those community links also appear in the header, wrapping onto a second row on mobile. All homepage external links open in a new tab; dashboard navigation stays in the current tab. Dashboard links lead to `/dashboard`; signed-out visitors go through login with that destination preserved. The homepage and public shares omit sidebar navigation and settings dialogs even when signed in. Existing authentication checks on protected routes remain intact. Sidebar visibility follows the router’s presented route matches, including the development style page, rather than the destination location. This keeps the shell and content together during loader delays and browser back/forward navigation.

`/dashboard` is the Overview sidebar item above Files. Files keeps its existing `/uploads` URL, so saved links and upload integrations continue to work. The file browser title and breadcrumb use the same terminology.

Overview uses the shared dashboard shell's horizontal padding and available width, keeping its content aligned with the other dashboard pages at every breakpoint.

## Data and behavior

- `POST /api/v1/search`: personal scope, newest first, five recent files and the full result count.
- `GET /api/v1/folders`: `sort: 'updated'`, four recently modified accessible folders and the full count (including collaborated folders as returned by the backend).
- `GET /api/v1/tags`: `sort: 'updated'`, four recently modified tags and the full count.
- Collection ordering happens before pagination in the backend, using the later of `updatedAt` and `createdAt` with a stable tie-breaker. Newly created, untouched collections therefore participate in recent activity too.
- All three requests run concurrently using the typed API client. Server loading uses `protectedAPIServer` and the existing session redirect wrapper. Browser navigation starts the same owner-scoped Query request without blocking the page shell; SSR data hydrates into that shared cache. See [Navigation performance](navigation-performance.md).
- The client query is under the `library` key so upload completion, file mutations, and SSE processing events refresh the overview.
- Recent file rows open the existing preview with previous/next navigation through the five recent files. Quarantined files cannot be previewed. NSFW thumbnails and collection covers are concealed; unavailable thumbnails use an icon.
- Upload controls use the existing upload queue and page drop zone. Upload permission comes from the viewer, with authorization enforced by the backend.
- Folder and tag cards link to their existing detail pages. Each section has an empty state and a link to its full browser. Initial failures use the route retry UI; refresh failures retain existing data with an inline retry.
- Small screens stack cards and omit the file date column. Long filenames truncate within the row; the preview button exposes the complete filename to assistive technology.

## Reference and scope

Checked the adjacent original `chibisafe/packages/next/src/app/dashboard/page.tsx` and `(home)/page.tsx`, the local backend routes, and `src/utils/openapiSchema.ts`. The original dashboard is an uploads browser; this summary is an intentional new entry point. The homepage intentionally offers no anonymous upload or registration flow and does not port the original configurable minimal-homepage mode. Activity means recent library contents, not an audit timeline or historical statistics.

Key files: `src/routes/_default.index.tsx`, `src/routes/_default._dashboard.dashboard.tsx`, `src/components/library/Overview.tsx`, `src/utils/overviewQuery.ts`, and `src/routes/_default.tsx`.

## Verification

TypeScript and the production build pass. Four focused overview query tests cover request bounds, totals, and failures from each endpoint; existing library query and navigation/auth tests also pass. Playwright checked the homepage and overview at 1440px and 390px, the signed-out dashboard login destination, signed-in homepage sidebar isolation, and opening a recent file preview. Authenticated overview checks used an isolated fixture backend, not a live user account. Repository-wide Biome reports a preexisting formatting issue in `src/components/SidebarTools.tsx`; changed source files pass.

A frame-by-frame Playwright navigation check with delayed authentication (400ms) and overview data (1400ms) reproduced both mixed homepage/sidebar and dashboard/no-sidebar states before the fix. The same check passes with presented route matches.
