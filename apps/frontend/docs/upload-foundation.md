# Automatic upload foundation

Implemented 2026-09-26. This supersedes the user-selectable transport modes described in earlier library notes.

## User behavior

- Upload files is rendered on the first render, including while account permissions load. It is disabled until upload permission is known; enabling it does not change the toolbar geometry.
- There are no upload transport options. The user approved automatic transport instead of the proposed request-mode label change.
- Picker and PC file drops use the same queue. `/uploads` has no destination, even with search/tag filters active. `/folders/$uuid` sets `folderUuid`; `/tags/$uuid` sets `tagUuid`. Existing collection-card drops retain their card destination.
- Nonempty files use upload sessions automatically. Empty files use `/upload` because session creation requires positive `totalSize`. No batch request is used by the dashboard.
- Queue controls include pause, resume, cancel, recovery file selection, and Start again for failed sessions. Cancellation is unavailable once assembly is observed. The queue is a centered bottom upload dock, collapsed by default, with an wide drawer that expands upward into a scrollable activity list. It never takes space from the file grid. Unfinished tasks appear before finished tasks; ten rows per page bound rendered DOM size. The island moves above the bulk-selection toolbar when present, respects safe areas, and fits mobile viewports. Escape collapses it and returns focus to its trigger; collapsed controls are inert. Clear finished removes completed/cancelled entries.
- Client navigation between the signed-in homepage and dashboard keeps the queue alive. Leaving those pages aborts active client transfers and saves recovery metadata. Leaving or reloading with active transfers triggers the browser's standard unload confirmation where supported.

## Paste uploads

Paste clipboard files on `/` or dashboard pages to start an upload immediately. This includes images copied from a browser when it exposes the image as a clipboard file. The existing queue displays progress and errors. A folder detail page sends its `folderUuid`, a tag detail page sends its `tagUuid`, and other pages upload to the library. A focused collection dropzone keeps its existing paste destination.

`src/components/library/LibraryUploads.tsx` handles the window paste event and uses the upload queue mounted in `src/routes/_default.tsx`. The window listener leaves paste in editable controls and dialogs to those controls. Clipboard text, HTML, or URLs alone do not start an upload. Clipboard uploads require a signed-in viewer with `canUploadFiles`. They use `POST /api/v1/upload-sessions` and the existing chunk endpoint, with `POST /api/v1/upload` for empty files. Folder and tag authorization and duplicate handling follow the same backend rules as file drops.

The original frontend's `GlobalDropZone` also reads files from the native clipboard event. The homepage and dashboard share the completion event stream. Stream errors trigger a session check on protected dashboard pages. On the public homepage, upload requests and navigation handle session expiry. The browser checks in `tests/clipboard-upload-browser.test.mjs` use an isolated fixture to exercise the clipboard payload and upload queue.

## Transport and memory

One scheduler limits the shared queue to three active file transfers, including simultaneous picker, drop, and paste calls. Processing releases its transfer slot immediately, while its worker continues polling and retains cancellation on provider teardown. Each new file sends sequential 90 MiB chunks, with the final chunk sliced to the remaining bytes. Chunk ranges are computed as needed, rather than allocating an array proportional to file size.

The frontend uses File/Blob slices and multipart XHR. It does not read an entire large file into an ArrayBuffer, encode it as base64, or store file bytes for recovery. Identity checking reads at most 128 KiB per file, sequentially while adding files. Browser/network internals can allocate their own buffers; this is not a promise of an exact process-RAM ceiling. Completion/cancellation releases queue File references. Durable progress advances only when a chunk receives HTTP 204 or a status read confirms receipt. Separately, live XHR events drive the visible transferred percentage and smoothed transfer speed, at most roughly 10 updates per second plus acknowledgement/final events. Multipart overhead is normalized to the chunk payload size. Restored bytes initialize the baseline instead of inflating transfer speed. Sending the last byte shows Waiting for server, then Processing after acknowledgement; only a completed session is presented as Complete. Completion refreshes are debounced.

The proxy forwards request/response streams. The inspected backend streams parts to temporary disk files, assembles through streams, and hashes the final file through a stream. Backend thumbnail/media processing has separate resource requirements.

The forthcoming settings field `defaultChunkSize` is not in the checked-in API contract yet. Until it is published, new sessions use 90 MiB (94,371,840 bytes). Once available, wire validated settings into new-task creation only; never overwrite the chunk size of an existing session. Three concurrent requests may each contain a 90 MiB slice. Per-file chunk parallelism remains disabled to bound concurrent request bodies.

## Retry and resume

- Transient network failures and HTTP 408/429/500/502/503/504 retry up to four times with exponential backoff and jitter, once a session UUID is known.
- Offline tasks wait for connectivity instead of burning through retries. Pausing/cancelling interrupts waits and transfers.
- Every retry fetches session status and received chunk indices. An unsuccessful chunk response is reconciled first: an acknowledged chunk is skipped, completed uploads succeed, and assembling sessions are polled instead of reuploaded.
- Ordinary transfer 4xx failures are surfaced, not repeatedly retried. Session reads/creation have 30-second deadlines; chunk requests have a ten-minute deadline and require HTTP 204. Assembly polling has no overall ten-minute cutoff: it continues until the server reports completed, failed, or expired. Status-read failures keep the task assembling with an explicit status-unavailable message and exponential polling backoff capped at 30 seconds. A successful read clears that message. Loss of status visibility alone never marks the upload failed.
- A session-creation response lost before its UUID is known cannot safely be retried automatically with this contract. The UI asks the user to check uploads before retrying. Backend idempotency is required to close that gap.
- Per-task Web Locks prevent simultaneous transfer of the same saved task in cooperating tabs where supported. They are not a backend concurrency guarantee.

## Reload recovery

Recovery records live in account-scoped, per-task localStorage keys (`chibi.uploads.v2.<userUuid>.<taskId>`). Per-task records avoid rewriting the whole queue and overwriting unrelated tasks from another tab. Completed/cancelled records are removed. Storage failures produce a warning while allowing current-page uploads to continue.

Records contain filename, size, modification time, a sampled SHA-256 fingerprint, destination, chunk size, task ID, session UUID, returned totalChunks, and expiresAt. Older records without the latter two fields remain valid and are enriched on the next successful session read. Existing sessions retain their original chunk size, including the previous 5 MiB default. They never contain file bytes or credentials. After reload, the user reselects the original file; matching files reuse the saved session. Dropping/reselecting on the original destination also reconnects matching awaiting-file tasks. Explicit recovery controls retain the original destination regardless of the currently viewed page.

Matching checks name, size, modification time, and hashes of the first/last 64 KiB (or the complete file if smaller than 128 KiB). This catches ordinary mistaken selections, not deliberate same-metadata modifications confined to the unsampled middle. It is not a full-file integrity proof. On insecure LAN HTTP origins without SubtleCrypto, a bounded non-cryptographic sample hash is used instead so uploading remains available. Task IDs use the existing ULID library. File/chunk checksums in the backend contract would strengthen that guarantee without a redundant full-file scan before upload.

## Backend investigation and outstanding work

The local backend changed during this pass. The initial missing permission checks and direct chunk-path overwrite observations are superseded: the later inspected version checks `canUploadFiles`, stages chunk writes in unique temporary paths, and rejects already-recorded chunks. No backend files were changed by this frontend work, and staging deployment of those changes was not verified.

Current source observations:

| Finding | Evidence and impact | Recommended backend follow-up |
| --- | --- | --- |
| Direct/batch do not chunk automatically | `apps/api/src/app.ts:60` caps multipart file parts at 90 MiB. Whole-file endpoints stream those parts; the frontend now uses the backend team's requested 90 MiB session default. A large whole-file request can be rejected instead of split. | Keep dashboard sessions automatic. Document actual part limits/capabilities in the API. |
| Session lifetime is fixed | `routes/v1/uploadSessions.ts:37` and creation set a 24-hour expiry. Received chunks update `updated_at`, not expiry. | Decide whether active sessions should renew within a maximum retention period. |
| Lost creation response has no recovery key | Session creation accepts filename/size/chunk size/destination but no client idempotency key. | Add an idempotency key and deterministic lookup/retry semantics. |
| Cancellation can race assembly | DELETE removes chunks/session without checking or synchronizing with assembling state. | Make cancel an atomic state transition coordinated with chunk commit and assembly. |
| Duplicate detection returns before applying destinations | `util/processFile.ts`, early `dbFile` return in `finalizeUpload`, bypasses later insertion/membership work. Uploading an existing file into a new folder/tag may report success without attaching it. | Attach requested authorized destinations to the existing file and invalidate their caches before returning duplicate success. |
| Limited recovery/result metadata | Session GET lacks stored filename/size/chunk size, file identity/checksums, and completed file UUID. | Return stable session metadata and completed result; add chunk integrity/idempotency guarantees. |

These are source findings, not staging mutation results. Backend changes remain separate as requested. Streamed assembly, real storage quotas, deduplication/membership behavior, and concurrent cancellation need backend integration tests before claiming uploads always succeed.

## Verification and files

Unit tests cover concurrent enqueue limits, queued cancellation, released File references, recovery validation and identity matching, retries using the existing session, non-replay of unknown creation outcomes, missing-chunk byte ranges, lost-final-response reconciliation, multipart error/abort handling, and empty-file fallback.

Chromium fixture checks verify stable Upload button bounds during delayed permission loading, removed mode options, actual browser file-drop events for all three page destinations, and pause/reload/reselection of an 11 MiB file. The recovered upload reused its session and did not resend chunk zero. Fixture tests do not mutate staging records.

Key files: `src/utils/upload.ts`, `uploadQueue.ts`, `uploadRecovery.ts`, `src/hooks/useUploadQueue.ts`, `src/store/uploads.ts`, `src/components/library/UploadQueue.tsx`, `CollectionDropzone.tsx`, `src/components/UploadFilesButton.tsx`, and the dashboard layout.

Initial foundation verification: TypeScript, repository-wide Biome, all 32 tests, and production build passed. Build output contains dependency `use client` directive warnings. Additional Chromium checks confirm uploads without SubtleCrypto/randomUUID and mobile queue bounds. Progress uses the shared accent color; destination links navigate within the app so viewing a destination does not reload/interrupt the queue.

Backend implementation choices remain separate. For each listed follow-up, deferring costs no implementation effort and leaves the documented limitation in place. Creation idempotency and cancellation coordination are medium-effort protocol/concurrency changes with moderate maintenance and integration-test requirements; duplicate destination attachment is a smaller shared-finalization change with permission/cache regression risk; sliding expiry and richer session metadata are small-to-medium contract changes with compatibility considerations. The recommended direction is to fix duplicate destination attachment and cancellation coordination first, then add idempotent creation and richer recovery metadata. Browser-only retries cannot substitute for those server guarantees.

## Backend-team protocol alignment

The follow-up adds descriptor persistence, backward-compatible checkpoints, acknowledged progress, exact chunk response validation, resilient processing polling, and transfer-slot release during processing. Focused regression tests cover these paths, including recovery from a processing-status outage without reuploading chunks. Cancellation during assembly remains disabled pending backend coordination guarantees. No backend or generated-schema changes were made in this follow-up.

## Floating upload island and live progress

The island uses existing card/input/accent tokens, layered shadows, a pill-shaped collapsed dock, a rounded expanded drawer, compact file rows, tabular numeric status, 44px action targets, interruptible expansion and icon transitions, and reduced-motion overrides. No additional animation dependency was added. Live transfer percentage is transient and does not change persisted recovery semantics. The dock shows byte-weighted overall progress over unfinished tasks only, so completed history never advances a newly started upload; the expanded header shows aggregate speed and an approximate transfer ETA (excluding processing). Rows show size, live progress, speed and 96 × 96 WebP previews for supported local images. The queue retains only the small preview Blob after completion, releasing the original File. Object URLs are revoked when rows unmount; clearing history releases the preview Blobs. Previews are never persisted to localStorage. Pause all, Resume all, and Cancel all operate on eligible tasks only; processing tasks remain protected from cancellation. Key additional file: `src/utils/uploadProgress.ts`.

When every task is finished, the collapsed dock shows its status without a full progress bar or 100% label. The entire top row of the expanded sheet minimizes it, with a visible Minimize label on the right. Clear finished sits on the row below. The completed count appears once in the footer, including while uploads are active. The same button keeps keyboard focus across expansion changes, and Escape minimizes the open sheet. These presentation changes use the existing queue state and require no API or permission changes.

Browser fixture verification used a throttled 12 MiB upload: multiple intermediate percentages and live speed appeared within its single chunk. Checks passed for unchanged toolbar bounds, expand/collapse, Escape focus return, mobile width, bulk-toolbar clearance, completion and dismissal, with no browser errors. Backend files remain untouched.

The design follows the supplied centered bottom-dock reference: aggregate percentage in the collapsed pill, an upward-expanding wide drawer with compact rows and bulk controls, and a stacked mobile layout. A Vite development error middleware ignores only ECONNRESET for requests already marked aborted, preventing deliberate pause/cancel from opening the error overlay; other errors remain visible. Browser fixture checks passed for bulk pause/resume/cancel and clearing finished tasks, in addition to live-progress and keyboard checks.

Page-scoped window drop listeners cover the navbar, sidebar, page margins and floating dock on uploads and folder/tag-content routes. Drops within existing collection dropzones remain owned by those controls to prevent duplicate uploads and preserve card-specific destinations. Permission checks still apply, and listeners are removed when the page unmounts. Browser regressions verified completed thumbnails after collapse/reopen, a new upload starting at 0% with completed history present, and actual OS-style drops outside the main container uploading exactly once with the correct plain/folder/tag destination.

## Completed file links and incremental refresh

Completed session SSE events provide the authoritative session UUID, file UUID and stored filename. The queue correlates by session UUID, opens the resulting media URL in a new tab, and offers copy-link with success/error feedback once complete. Direct empty-file uploads obtain their result from the upload response. Never construct a link from the user's original filename or guess a match from the file list.

At 100% transferred the row hides its bar; processing retains its percentage aligned with its status. Completed rows hide the percentage and replace the checkmark with copy-link. Each completed worker refreshes independently of other active transfers. Queue and SSE invalidation timers coalesce within a fixed 300/250ms window rather than postponing refresh on every completion.

Contract limitation: session GET does not return final file metadata. If the completion event was missed (including offline/reload recovery), a poll-completed task cannot recover its link. Its filename remains plain and copy-link is disabled with an accessible explanation. Backend follow-up: include final file UUID and stored filename in completed session GET responses. SSE is not a durable result lookup. Backend changes remain separate.

## Shared readiness and queue ownership

UploadQueueProvider owns one runtime for the signed-in homepage and dashboard. The current account, recovery initialization, and ready state are shared through React context, replacing the module-level WeakMap and separately assigned ownership guard. Picker buttons, dropzones, and paste uploads enable once recovery initialization has finished for the current account and upload permission is present. Storage failures warn but do not indefinitely disable uploads.

The context lives separately in `src/store/uploadQueueContext.ts`. Recreating it inside the provider/hook module during Vite hot reload could leave mounted providers and refreshed consumers using different context objects, causing the missing-provider render error during development navigation.

Regression verification reproduced the exact error in Chromium by editing the provider/hook module while `/uploads` was mounted. After separating the context, the same hot reload followed by navigation to `/folders` passed without console or page errors, as did repeated navigation between both routes using the local fixture backend.

Account changes stop and persist the old runtime before restoring the new account's records. Provider teardown clears ownership and active UI tasks. A remount creates a fresh runtime. Delayed picker callbacks are checked against the runtime's current owner before enqueueing. The misleading account-still-loading toast has been removed. Controls reflect the shared readiness state.
