# API contract migration, 2026-09-26

## Behavior and contracts

- `/uploads`, `/folders/$uuid`, `/tags/$uuid`, and file pickers use `POST /api/v1/search`. The JSON body carries `query`, `folderUuid`, `scopeTagUuid`, optional `tagUuids`, and sort. Pagination remains in URL `limit`/`offset`. `scopeTagUuid` includes descendants according to the contract; selected tags remain the separate union filter. The UI's `name` sort maps to `name-asc`. Sort changes reset pagination and selection. Initial route data still comes from the corresponding list endpoint.
- Folder/tag collection names and public shared files have no search replacement in the schema. Their unsupported search controls are removed; paginated browsing remains. Collection inputs used for membership/tag selection still load every page and filter their complete choices locally.
- Membership mutations use `POST /api/v1/file-memberships` with singular `targetType`, `operation`, `targetUuids`, and `fileUuids`. Single-target and multi-target actions use the same request. Tag creation attaches through this endpoint too. Per-target/file failures remain visible and do not close the mutation dialog as a success.
- Current folder memberships load only when the details section is expanded. The removed bulk lookup is replaced with `GET /api/v1/files/{uuid}`, in batches of four. React Query caches the selected snapshot and invalidates it after library mutations. Large selections require one read per file; a future bulk read contract could avoid that cost.
- Role permission and quota dialogs use `PATCH /api/v1/roles/{uuid}` with `{ permissions }` or `{ storageQuota }`. Snippet permissions have been removed. Permission input is validated as booleans before sending it to the backend.
- Admin file/quarantine list flags use the contract's string `'true'` values.
- Upload options are resumable sessions and single-request batches. The old `/upload` chunk protocol is removed. Sessions declare a client-selected 5 MiB chunk size, retained on the task for resume; batch requests need no settings fetch. Upload targets, progress, session polling, pause/resume/cancel, and partial-failure feedback remain in place. Multipart bodies still use explicit XHR because the schema's JSON media types do not describe the inspected backend transport correctly.

## Permissions and implementation

Backend authorization remains authoritative; search requests retain folder/tag scope rather than searching the whole library and filtering one page. Public shares continue to use their anonymous share endpoints, never the authenticated search endpoint.

Key files: `src/utils/libraryQueries.ts`, `src/components/Masonries/files/UploadsBrowser.tsx`, `src/components/library/EntityPicker.tsx`, `FileActions.tsx`, `src/actions/library.ts`, role actions/dialogs, `src/utils/upload.ts`, and `src/hooks/useUploadQueue.ts`.

The original product's local `packages/next/src/actions/BulkActions.ts` remains the behavior reference for selected-file mutations and refresh. Current generated endpoints govern this migration. The owner refreshed the schema to include folder/tag search scopes; no generated types were hand edited.

## Verification and limits

Focused regression tests cover scoped search request serialization, backend errors, bounded membership reads and cancellation, and whole-file batch uploads without chunk configuration. Existing transport/chunk-boundary tests remain relevant to session uploads. Typecheck, Biome, all 26 tests, and the production build passed. The build emitted dependency `use client` directive warnings. Live backend uploads and role/membership mutations are not exercised by these fixture tests.

Passkey credential schemas, audit event additions, and dynamically rendered settings need no current caller changes. Type/date filters and the remaining sort orders are now exposed by the [completion pass](library-completion.md). Direct whole-file `/upload` is also available alongside sessions and batches. The historical cancellation and cache observations require verification against the current API.
