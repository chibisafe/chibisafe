# Uploads browser

Updated 2026-09-26. **Current uploader behavior:** see [Automatic upload foundation](upload-foundation.md). User-selectable upload modes described below are historical; the dashboard now chooses resumable sessions automatically, with reload recovery by file reselection and page-level drops.

The `/uploads` page uses an overview-style header with a blue Files label, an All you own heading, and a result count/page indicator beneath it, using the overview subtitle styling. Loading and error text replace the count while results are unavailable. Upload files sits alongside the heading, retaining its permission and queue-readiness checks. The full-width toolbar below keeps search, sorting, view controls, and filters in one row. Folder and tag detail pages use the same shared header, with Folders/Tags as the label and the collection name as the heading. Settings sits immediately before Upload files in the header, and the upload action retains its folder/tag destination. `UploadsHeader.tsx` wraps the shared `PageHeader.tsx` and is shared with the route pending state to keep the header stable while loading. This is a presentation-only change with no API changes.

Search flexes into the available space; compact labels and local horizontal scrolling preserve the row on narrow screens. Loading, empty results, errors, and retry are explicit. Selection is retained across view changes and cleared on page/search/sort changes. Preview navigation follows the visible order.

Uploads, folder files, and tag files now use the same browser with 50-item API pagination, search, server-side sorting, and masonry/list selection. Page/search changes clear selection. A count reduction after deletion moves the browser back to an available page. Folder/tag selections support paginated membership pickers, and uploads can filter by a union of selected tags (including descendants). Search and sorting use `POST /search` with `folderUuid`, `scopeTagUuid`, and `tagUuids` as appropriate.

Selected-file actions include confirmed deletion, a combined staged Manage folders and tags dialog, thumbnail regeneration for owned files, and quarantine/restore for eligible files and file managers. See [Bulk file actions](bulk-file-actions.md) for affected-file previews, Undo, and partial-failure behavior. The action dialog snapshots the selected UUIDs. Partial membership failures remain open with per-file codes while successful changes refresh. Preview Share copies the public media URL; regeneration is wired; information fetches the file detail endpoint; download uses the same-origin authenticated proxy. Deletion closes only after success. Thumbnail URLs include the backend version token.

### File operation coverage

All paths start with `/api/v1`.

| API | UI |
| --- | --- |
| `GET /files` | Initial uploads route data and admin listings |
| `GET /files/{uuid}` | Preview information |
| `GET /files/{uuid}/download` | Preview download |
| `POST /files/bulk-delete` | Single preview and selected-file deletion |
| `POST /files/{uuid}/regenerate-thumbnail`, `/files/bulk-regenerate-thumbnails` | Single and bulk regeneration |
| `POST/DELETE /files/{uuid}/quarantine` | Single-file quarantine/restore |
| `POST /files/bulk-quarantine`, `/files/bulk-unquarantine` | Bulk moderation |
| `POST /file-memberships` | Information-sheet membership inputs and floating selection actions; see folder/tag docs |
| `POST /search` | File browsing, text search, scoped/tag filters, and sorting before pagination |

Administrative listing flags still belong to the existing admin routes; this pass concentrates on personal library operations, with moderation controls visible only to managers.

### Shared upload queue

`src/hooks/useUploadQueue.ts`, `src/utils/upload.ts`, `src/store/uploads.ts`, and `UploadQueue.tsx` replace the repeated picker/folder-drop/tag-drop logic. There is one task per file, or one task for a single-request batch. Progress aggregates bytes across chunks; errors and status are visible. Sessions use a client-selected 5 MiB chunk size, retained on the task for resume. Batch uploads do not require upload settings. Completed/cancelled tasks can be cleared to release their browser file references.

- **Resumable** (default): creates `/upload-sessions`, sends multipart chunks to `/upload-sessions/{uuid}/chunks/{index}`, reads status and received indices with `GET /upload-sessions/{uuid}`, and cancels with `DELETE /upload-sessions/{uuid}`. Resume skips received chunks and recognizes an already-completed session. Completion is reported only after server assembly completes. Pause/resume retains the browser File while this dashboard remains open; cross-reload file re-selection/persistence is not implemented or promised.
- **Direct:** sends one whole file per request to `/upload`, with folder/tag destination headers. Non-resumable; retries may duplicate a write whose response was lost.
- **Single request batch:** sends the selected files to `/bulk-upload` with destination headers. It does not claim resumability or atomic batch success.
- `/sse` refreshes library data after post-processing and upload completion. Status polling also covers a disconnected event stream. Post-processing failures produce feedback.

Binary bodies use explicit FormData/XHR because the inspected backend consumes multipart although OpenAPI advertises JSON. No schema casts or edits were introduced. Cancel is not offered once assembly is observed. Large-file data is sliced as needed instead of buffering the entire upload into memory.

### Shared usability fixes

Masonry is deferred until hydration because its implementation constructs ResizeObserver during render. Dashboard navigation collapses on small screens and the content column can shrink. Folder/tag cards have direct touch/keyboard links and labeled selection controls. Dialogs receive their actual accessible titles and separate disabled confirmation from an in-flight submission.

### Earlier fixture verification

Thirteen unit tests pass, including new multipart rejection/abort handling, listener cleanup, chunk boundaries, and offsets above 4 GiB. Local fixture browser tests exercised pagination, bulk folder assignment, partial failures, bulk moderation/regeneration, fresh metadata, session upload/pause/resume/cancel, compatibility and batch uploads, bulk deletion/page correction, and mobile bounds. This verifies frontend requests and state transitions, not actual staging file processing. The later completion pass verifies responsive media layouts and failed-media feedback.

### Reference and intentional differences

The original product uses `packages/next/src/components/Pagination.tsx` and `actions/BulkActions.ts` for paginated browsing and batch operations. This frontend keeps debounced search rather than Enter-to-submit search. Browser state currently lasts for the page session; only the combined-tag entry point uses URL query state. Sorting is requested from `/search` and applies across pages.

### Selection toolbar

Selecting a card checkbox shows a fixed bottom bar with Reset selection, Select all, the selected count, and an Actions menu. There is no Select page control in the page toolbar. Select all selects eligible items on the current page, not the entire library. Touch checkboxes remain visible. Space at the bottom of the library prevents the bar from covering the last items.

The same bar handles folder/tag collection deletion and combined-tag search, and file actions on existing admin file listings. Dialogs retain their snapshot and partial-failure handling. Files remain selected until a successful bulk operation or an explicit reset/page change, except thumbnail regeneration: confirming it clears selection immediately and reports background progress and results through a toast. See [bulk file actions](bulk-file-actions.md).

File selection performance: `FilesMasonry.tsx` memoizes the grid and keeps Masonic's renderer identity stable across selection updates. Masonic treats the renderer as a React component type; an inline function caused mounted cards to be replaced on every parent selection update. Cards now subscribe to a per-file boolean atom backed by a shared selection Set in `src/store/filesMasonry.ts`. Selecting another file only updates affected card subscriptions; entering or leaving selection mode still updates all mounted cards to switch their controls. The existing UUID array remains the source for list selection and bulk actions. These are local UI changes with no API or permission changes.

Regression coverage in `src/store/filesMasonry.test.ts` checks per-file notifications, select all, deselection, reset, and mobile selection mode. A local 50-file browser fixture verified preserved mounted card DOM nodes with details on/off, keyboard focus after Space, card toggling, select all/reset, and mobile mode followed by preview. This verifies interaction behavior, not production latency timings.

### Tag filter popover

Every Filter by tags entry point in the shared file browser uses `TagFilter.tsx`. It opens a compact anchored popover, autofocuses the tag input, and shares `CollectionInput.tsx` with file information. The dropdown button shows all available unselected tags; typing filters the complete paginated choice list locally. Enter attaches a filter, pills remove it, and the split clear button resets it. Filters apply immediately and clear the current file selection/page. Escape closes the dropdown first and then the popover, restoring focus to its trigger. No modal confirmation or tag creation is used for filtering.

The SSE proxy uses a dedicated HTTP/1.1 connection pool. Sharing Node 26’s default HTTP/2 pool with an open event stream blocked mutations and reloads; see [server request logging](request-logging.md) for diagnosis and the TLS regression test.

## Content layout and feedback

File masonry and list views render directly in the content width, without card padding, borders, or shadows around the grid. The toolbar remains a separate panel. Folder and tag detail inject Settings into the shared page header beside Upload files and display the collection name there. Global Sonner toasts use the dark theme, and toast descendants inherit the toast foreground to avoid the universal text-color rule obscuring success messages.

### Full-width library cards

Files, folders, and tags retain the existing Masonic placement, responsive column counts, and 8px gutter. Card media now fills the computed column width rather than centering an intrinsic-width thumbnail in a wider column. File images and hover videos preserve their natural aspect ratio. Collection covers also fill the column, with a reduced 224px minimum height to keep two-line names, selection controls, and Settings readable on short landscape covers. `object-cover` crops short covers without stretching them; other covers follow their thumbnail proportions. Names clamp to two lines with the complete name in the title and accessible link label.

Empty collections and covers without a supported thumbnail share a square placeholder with the same 224px minimum height. Its smaller file icon sits above the label and controls. Unsupported cover filenames remain available to screen readers. Folder video covers remain static; tag and file hover previews use the same sizing as their thumbnails.

Owned files have no ownership label or reserved ownership row. Only an explicit `isOwner: false` renders Shared in folder file cards and lists or the ownership explanation in file information. Missing ownership remains unlabeled. Existing selection, mutation permissions, and API requests are unchanged.

Key files: `UploadsHeader.tsx`, `UploadsBrowser.tsx`, `FilesMasonry.tsx`, `FileOwnership.tsx`, `FileInformationContent.tsx`, `CollectionCard.tsx`, and `utils/folderCollaboration.ts`. This affects `/uploads`, `/folders`, `/folders/$uuid`, `/tags`, and `/tags/$uuid`, plus other consumers of the shared file masonry. Collection/search endpoints and generated OpenAPI types are unchanged.

Validation for this change: TypeScript, the production build, focused Biome checks, eight ownership/selection/quarantine tests, and the existing collection-card browser interaction test pass. An isolated API with synthetic portrait, landscape, square, narrow, and panorama thumbnails verified column filling, image proportions or minimum-height cover cropping, 8px horizontal gutters, empty cards, ownership labels, header Settings dialogs, control bounds, and page bounds at 320px, 390px, 1440px, and 1920px. This verifies frontend layout with fixtures; the user's live image collection was not tested. Repository-wide Biome still reports the preexisting formatting issue in `SidebarTools.tsx:30`. The build emits dependency `use client` directive warnings.

## API migration verification

The 2026-09-26 contract migration is covered separately in [API migration](api-migration.md). Earlier fixture coverage above predates the removal of compatibility uploads. The later [completion pass](library-completion.md) adds direct whole-file uploads, type/date filters, both remaining sort orders, scoped tag filters, and responsive media/error handling.

## Dashboard navigation polish

On `/uploads`, `/folders/$uuid`, and `/tags/$uuid`, the result count and page indicator appear once beneath the main heading; right-aligned Previous/Next controls appear above and below the files. The loading layout reserves space for the top controls. Pagination updates the page state, clears selection, and honors loading/error states. Count labels use the normal panel label typography, color, and left inset. Folder and tag collection lists use the same paired pagination.

The tag filter closes through its trigger, Done, outside interaction, or Escape. Selecting a tag clears the input and closes the inner list without reopening it; the outer popover remains available for additional filters. The filter uses manual combobox opening on typing or the arrow, while other collection inputs retain focus-triggered opening. Portalled listbox interactions count as inside the filter.

Local browser fixtures verified paired pagination, tag selection followed by trigger/Done/outside dismissal, and absence of browser errors.
