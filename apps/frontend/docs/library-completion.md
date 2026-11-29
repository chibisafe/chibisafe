# Uploads, Folders, and Tags completion pass

Audited and implemented 2026-09-26, after the API migration. Scope is the three sections selected for the first pass, not the unrelated account/admin backlog in `dashboard-gaps.md`. Existing uncommitted work was preserved. Backend code and generated OpenAPI types were not changed.

## Contract coverage recheck

The current `src/utils/openapiSchema.ts` is the contract reference. The local original frontend's `BulkActions.ts` and `AlbumSettingsDialogActions.ts` remain behavioral references for membership, deletion, purge, and sharing. Existing frontend implementations already cover folder/tag CRUD, bulk deletion, file details/download/deletion, single/bulk thumbnail regeneration, membership mutations, moderation, folder sharing/collaboration/ZIP, public shares, and resumable/batch uploads. Those operations were not reimplemented.

| Remaining gap found | Implemented result |
| --- | --- |
| `/search` type/date fields were unused | File Filters popover in Uploads, folder files, and tag files. All six file types; inclusive UTC start/end dates; invalid range feedback; Apply and Reset. Combined with text, scope, and selected tags before pagination. |
| Two advertised sort orders absent | Name Z–A and smallest first, alongside the four existing orders. Local sorting helper also supports both for callers that use it. |
| Tag filter limited to Uploads | The existing searchable tag popover now works inside folder/tag scopes. Empty filtered results offer Clear filters without removing the route scope. |
| `/upload` had no current caller | Direct upload option, one whole file per request. Resumable remains the default; batch remains available. Direct multipart uses `file`, batch uses `files`; both preserve destination headers and queue feedback. This is not the removed legacy chunk protocol. |
| Folder settings explicitly hid existing-file membership controls | Add existing files and Remove files are restored for owners, using the shared paginated picker. Removal keeps the underlying files. |
| Tag detail had duplicate headings/toolbars | One shared browser toolbar, Home / Tags / name breadcrumbs, and a Settings dialog containing existing tag operations. |
| Folder/tag detail state could carry across UUID changes | Browser keyed by collection UUID. Rename dialog starts with the current name. |
| Unknown file ownership could enable bulk editing | Uploads browser requires explicit ownership or the manager permission. Regeneration remains owner-only. |
| Error responses with no count could reset pagination | Files, collection lists, and membership file pickers retain their page on a failed fetch and allow retry. |
| Portrait video/audio sizing and missing-dimension previews | Viewport-bounded media; responsive audio player; image/video preview without stored dimensions; wrapped fallback filenames. |
| Failed media could spin forever | Visible preview-error fallback; file-specific load state; media remounts when changing files; explicit Close preview button. |
| Delayed swipe could navigate after close | Swipe timers cleaned up on file change/close. Arrow shortcuts do not interfere with editable fields or media controls. |
| Failed tag creation/folder edits discarded drafts or escaped to an error boundary | Explicit form submission preserves input. Redundant accessible labels were removed from folder/tag forms so field names are announced once. RPCs have a 35-second deadline and return recoverable transport errors. Tag creation refreshes library queries without blocking on unrelated route loaders. |
| Successful mutations/uploads could be reported as failed when refresh rejected | Refresh failures are separated from the write result. Library mutations warn when refresh fails; completed uploads remain completed. Library RPCs have a client deadline. |
| Sharing form required manually typed ISO timestamps | Native local date/time input, converted to UTC for the existing action, with blank meaning no expiry. Existing values round-trip into local time. The sharing/collaborator sections use themed compact surfaces and ZIP uses the standard button style. |

## Key implementation files

- `src/components/library/FileFilters.tsx`, `src/components/Masonries/files/UploadsBrowser.tsx`, `src/utils/filesBrowser.ts`: filter UI, scoped requests, reset behavior, sorting, ownership gating.
- `src/utils/upload.ts`, `src/components/UploadFilesButton.tsx`, `src/hooks/useUploadQueue.ts`: direct multipart upload and completion state.
- `src/components/Masonries/files/FilesMasonryModal.tsx` and toolbar: media rendering, errors, keyboard/swipe lifecycle, closing.
- `src/components/dialogs/folders/FolderEditDialog.tsx`, `src/components/dialogs/tags/TagCreateDialog.tsx`, their actions, `src/hooks/useLibrary.ts`: retained drafts, bounded RPCs, refresh handling.
- `src/components/library/FolderManagement.tsx`, `CollectionActions.tsx`, folder/tag detail routes: management access and presentation.

Controls use existing React Aria primitives, theme tokens, compact popovers, and the shared button/field styles. Toolbars retain one row with local horizontal scrolling at narrow widths. Filter date inputs use a dark native color scheme so calendar controls stay visible. Backend authorization remains authoritative.

## Verification

- Baseline: typecheck and all 26 preexisting tests passed before implementation.
- Final checks: TypeScript, repository-wide Biome, all 27 tests, production build, and diff whitespace check passed. The build emits dependency `use client` directive warnings.
- Added direct-upload regression coverage; extended search serialization coverage with type/date/descending sort and sorting coverage for the two added orders.
- Isolated browser fixture checks exercise filter request bodies, date validation, pagination reset, empty-state clearing, descending sorting, folder-scoped tag filtering, adding existing files, tag settings/rename, direct upload, and mobile popover bounds.
- Generated a real portrait WebM in Chromium; verified portrait video, audio WAV, missing-dimension SVG, and a failed image at 1440px and 390px widths. Media bounds and error feedback checked; screenshots inspected.
- Failed folder-edit/tag-create RPC checks verify retained drafts and successful retry. Sharing checks exercise Tokyo local time to UTC conversion, editing back to local time, and clearing expiry.
- No real staging records were mutated. Browser tests use an isolated fixture server; they validate frontend requests/state/layout rather than backend storage, permissions, or processing. The user's dev server remains running.

## Remaining limitations and backend work

Multipart OpenAPI definitions, cache invalidation, thumbnail regeneration permissions, collaborator lookup, and upload cancellation behavior should be checked against the current API.

Collection-name search and public-share file search still have no current API contract. These controls remain absent rather than filtering only one page. Collaborator entry remains UUID-based because there is no ordinary-user directory endpoint. Upload sessions remain resumable only while the dashboard retains the browser File; cross-reload persistence is not promised. ZIP generation, two-user revocation, real upload assembly, and deployment/runtime behavior still require backend integration checks.

The existing Node HTTP/2 SSE isolation regression still passes. This pass did not change runtimes or the SSE implementation. Native Bun fetch does not use Undici's dispatcher option, so the dedicated-pool guarantee is Node-specific; switching package managers alone does not select a runtime.

Media playback was checked in Chromium, not every browser/codec. Existing mobile modal entrance-animation consistency remains a cosmetic verification item. Account, admin, snippets, invites, audit, and statistics remain outside this pass.
