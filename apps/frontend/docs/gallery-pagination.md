# Gallery pagination and URL state

## Behavior

The gallery URL is the source of truth for the current result set. Pagination uses one-based `page` parameters, such as `/uploads?page=3`, with 50 results per page. Page 1 omits the parameter. Previous, Next, and the page-number field with Go (or Enter) update browser history. Refreshing, bookmarking, and browser Back/Forward restore the selected page.

This applies to `/uploads`, `/folders`, `/tags`, folder and tag file galleries, `/admin/files`, `/admin/quarantine`, and `/share/$shareIdentifier`. Dialog pickers retain local pagination. Admin account tables are outside this feature.

File galleries also preserve `search`, `sort`, `view`, `tags`, `type`, `dateFrom`, `dateTo`, and source filters (`source`, `sourceMatch`, `creator`, `creatorMatch`, `domain`) where their controls are available. Folder lists preserve search and sort. Admin uploader and IP filters remain in `userUuid` and `ip`. Public shares currently expose only pagination. Unsupported search/filter controls remain absent.

Changing a result filter or sort resets the page to 1 and clears selection. Changing the view keeps the page. Search commits after 300 ms with history replacement to avoid an entry for every keystroke. Pending input is cancelled on navigation. Selection stays transient and is cleared when the gallery position changes, including Back/Forward.

Malformed, fractional, negative, and unsafe page values use page 1 without sending invalid offsets. A valid page beyond the returned total is corrected to the final page with history replacement. Empty results use page 1. Pagination is disabled during loading and errors so a missing count cannot incorrectly reset a bookmarked page. The page-jump field accepts only whole numbers within the known range; its Go button is disabled otherwise.

## Backend and behavior reference

The live [OpenAPI contract](https://staging-files.crwl.dev/api/docs/json), checked 2026-10-26, exposes `limit` and `offset`, with a total `count` in responses. It does not require cursors. The local backend `apps/api/src/routes/v1/search.ts` passes these values directly to `loadSearchedFiles`. Page 3 maps to `limit=50&offset=100`; numbered navigation needs no backend change.

Authenticated file galleries use `POST /api/v1/search`, quarantine uses `GET /api/v1/files`, collection lists use `GET /api/v1/folders` and `/api/v1/tags`, and public shares use `GET /api/v1/folders/public/{shareIdentifier}/files`. The existing session forwarding, authorization, admin guards, and public-share isolation remain in force. A page number grants no access.

The original [chibisafe pagination component](https://github.com/chibisafe/chibisafe/blob/master/packages/next/src/components/Pagination.tsx) also stores one-based pages in the URL and offers a page dropdown. This frontend uses a bounded numeric jump field instead, avoiding an option for every page in large libraries. The generated OpenAPI file is unchanged.

Offset pagination restores a position within the current sorted result set, not an immutable snapshot: uploads, deletions, or changes to sort fields can move files between pages. Returning via a saved URL does not freeze the library.

## Implementation and verification

- `src/utils/gallerySearch.ts`: shared validation and URL-to-API filter/sort mapping.
- `src/utils/libraryPagination.ts`: page size and safe page parsing.
- `src/hooks/useGallerySearch.ts`: URL navigation, debounced search drafts, and transient selection reset.
- `src/components/library/Pagination.tsx`: shared controls and count-based page correction.
- Gallery routes preload the URL-selected query, using the same query keys and request body as the rendered browser. Folder and tag detail routes inherit their parent search validation.
- `src/utils/gallerySearch.test.ts`: malformed page/filter handling and matching query identity after restoring a filtered bookmark.
- `tests/gallery-pagination-browser.test.mjs`: opt-in production-browser checks for all eight galleries, refresh/history, filtered page jumps, filter resets, page bounds, errors, empty lists, and mobile overflow. Use the isolated backend and environment variables documented in [navigation performance](navigation-performance.md); run this file separately from other fixture-based browser suites because they change shared fixture counts.

Verified under Node 24 and pnpm 12.6.0: typecheck, production build, 192 enabled tests, all three dedicated pagination browser scenarios, and all three existing navigation browser scenarios passed. The normal test command skipped nine opt-in scenarios; the six browser scenarios above were then run explicitly against the isolated fixture. Biome passes for changed files. Repository-wide lint still reports the pre-existing formatting issue in `src/components/SidebarTools.tsx`.
