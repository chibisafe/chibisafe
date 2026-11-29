# Library statistics in Administration

Administration → Statistics replaces the unavailable placeholder with a personal-library dashboard. The existing `/admin/statistics` redirect and `?admin=statistics` entry point still open this panel. Its frontend visibility retains Administration's `canManageSettings` gate.

## Backend scope and permissions

The current backend's `apps/api/src/routes/v1/statistics.ts` registers `GET /api/v1/statistics` behind `authMiddleware`. It requires a signed-in user, with no admin permission check. `getLibraryStatistics({ userId, topLimit })` scopes every query to the authenticated owner. This is personal inventory even when an administrator calls it. No all-users or instance-wide scope parameter exists. The panel says **Your library** and does not claim to show instance health.

The generated `LibraryStatistics` contract was refreshed with `pnpm build:openapi` with the owner's explicit permission. `topLimit` accepts 1–20 and defaults to five; this panel requests five. Browser requests use the existing same-origin API client/proxy, session handling, and cancellation signal. The query key includes the viewer UUID, data has a 60-second stale time, and cached statistics are discarded when the panel unmounts. There is no automatic polling, automatic failure retry, or window-focus refresh. Refresh explicitly refetches the endpoint; the backend may serve its private revision-keyed cached snapshot. Its `generatedAt` timestamp is displayed.

## Exposed data and presentation

- Summary: total files/bytes, mean known file size, files with/without metadata, and quarantine count. Storage gets a tinted hero card; file and average-size totals use tabular numerals.
- File composition: category ring and category, extension, or MIME-type breakdowns. Files/Storage changes the measure. Lists show six rows initially with disclosure for additional types. Counts and percentages accompany colors.
- Upload activity: 30 UTC calendar days or 12 UTC calendar months ending at the backend snapshot, with omitted periods filled with zeros. Bars have native value tooltips and an accessible disclosure table. First/latest upload and the busiest day cover the entire current inventory, independent of the selected chart window.
- Largest/smallest files: up to five named files, size, MIME type, upload date, and explicit quarantine labels. These are metadata-only rows, without media previews or download links.
- Duplicates: redundant bytes/files, group count, and hashed-file coverage. Exact stored-hash matches exclude one retained copy per group. The UI offers no deletion operation and does not imply that removing database duplicates necessarily reclaims physical disk space.
- Media: landscape, portrait, near-square, and unknown dimensions for images/videos. Near-square means a width/height ratio of 0.95–1.05 inclusive.
- Organization/metadata disclosure: owned folder/tag totals, populated/empty collections, direct file memberships, file/source/creator metadata coverage, and each processing status.

Quarantined files are included. Unknown sizes contribute zero bytes; the mean is null if no files have metadata. Zero means zero, while null means unavailable. Source coverage metrics can overlap. Shared collections and descendant-tag memberships are excluded from organization metrics. These are current inventory measurements: deleted files, download counts, bandwidth, historical storage growth, CPU, memory, and system uptime are unavailable.

The original chibisafe frontend's admin statistics page consumed `admin/service/statistics` and rendered system/service/filesystem/upload measurements. This frontend uses the new personal contract and intentionally does not reproduce unsupported system measurements.

## States, accessibility, and verification

The panel reuses AccountFeedback for loading and initial error/retry states. A failed refresh retains the last successful snapshot with an explicit error. Empty inventory shows zero-valued metrics and a first-upload message; empty activity windows and missing file-size metadata have separate explanations. Missing average size is labeled unavailable. Filenames and MIME types wrap on narrow screens. Existing React Aria buttons, grouped controls, selects, and tab panels preserve keyboard behavior. Chart values are available as text; transitions and loading motion respect reduced-motion preferences.

Key files: `src/components/admin/StatisticsSettings.tsx`, `src/components/admin/AdminSettingsDialog.tsx`, and `src/utils/statistics.ts`. Focused calendar tests cover omitted periods, leap days, UTC/month/year boundaries, stale/future points, zero denominators, fractional average sizes, and petabyte totals. Synthetic statistics are provided by `tests/fixtures/statistics.ts` through the isolated navigation backend for browser checks; no live library is modified.

Production-browser verification covered the populated and empty states, Files/Storage and category/extension controls, additional-type disclosure, 30-day/12-month charts and their data tables, smallest zero-byte files, organization/metadata disclosure, initial 403 with successful retry, failed refresh retaining the snapshot, and a denied Administration entry point making no statistics request. The dialog was checked at 1280px, 390px, and 320px with no horizontal panel overflow, including the long-filename fixture. Typecheck, the production build, and 193 runnable tests passed; six opt-in integration tests were skipped. Repository lint reports an existing formatting issue in `src/components/SidebarTools.tsx:30`; changed files pass Biome.

The backend endpoint could support a future ordinary-user statistics entry point. Making statistics available outside Administration or adding instance-wide aggregation is separate work.
