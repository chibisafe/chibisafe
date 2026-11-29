# Dashboard implementation inventory

Audited 2026-09-26. This is the baseline inventory. Senchou selected Uploads, Folders, and Tags for the first implementation pass.

**First-pass update:** UI/API coverage for UP-01, UP-03 through UP-08, FO-01 through FO-06, and TA-01 through TA-03 is now implemented, with shared pagination, selection, upload, and error handling. The subsequent API migration resolves file search through `/search`, including folder/tag scopes and server sorting. Unsupported collection-name/public-share search controls are removed. See [API migration](api-migration.md). See [uploads](uploads-browser.md), [folders](folders.md), and [tags](tags.md) for the current behavior and verification scope. The subsequent [completion pass](library-completion.md) implements the remaining search options/direct-upload operation and verifies UP-09 media layouts in Chromium. Unrelated sections and backend integration checks remain open. The table below preserves the original findings and historical endpoint names rather than claiming those findings or contracts are current.

## Scope and confidence

Source audit of every dashboard route, its controls/actions, the checked-in OpenAPI contract, relevant local backend implementations in `../backend`, and the original frontend in `../chibisafe/packages/next`. Includes the current uncommitted frontend changes. This is not an authenticated browser or mutation test; “implemented” means an implementation exists, not that it passed end-to-end verification. No application code or backend/schema was changed.

API paths below omit `/api/v1`. An advertised endpoint is not a claim that all its backend behavior is correct. Backend blockers are based on the checked-in contract and local source, not a fresh staging deployment check.

**Status:** Missing = no frontend flow; Partial = some flow exists; Broken = concrete implementation defect; Blocked = necessary API absent or unusable. IDs are stable discussion handles, not priorities.

## Options and estimates

Every row has two options: address it using the stated recommendation/profile, or defer it unchanged. Deferral costs no implementation effort, changes no other code, adds no new maintenance, and retains the exact missing behavior/risk described in that row. For broken or misleading controls, hiding/disabling the control is a third option: small effort, low implementation risk, local impact, low maintenance, but the capability remains unavailable.

Profiles below describe rough implementation scope, not elapsed-time promises. Each row's profile specifies effort, risk, impact on other code, and ongoing maintenance. These recommendations choose an implementation approach, not delivery priority.

| Profile | Effort | Implementation risk | Other-code impact | Maintenance |
| --- | --- | --- | --- | --- |
| Local | Small | Low | One feature's component/action | Low |
| Flow | Medium | Medium | Page, dialog, action, and invalidation | Moderate |
| Shared | Medium to large | Medium | Multiple sections or common state/transport | Moderate; centralize repeated behavior |
| New | Large | Medium | New routes plus reusable controls/actions | Moderate |
| Contract | Unknown until API agreed | High uncertainty | Backend contract plus frontend flow | Joint backend/frontend ownership |

## Uploads and file preview

Present: file listing, masonry/list views, debounced API search, batch-local sorting, selection, image/audio/video preview, navigation, metadata, download/open, single-file deletion, and chunked uploads.

| ID | Status | Missing behavior / evidence | API and recommended approach | Profile |
| --- | --- | --- | --- | --- |
| UP-01 | Partial | No pagination beyond the first 1,000 files; sorting covers only that batch. `src/routes/_default._dashboard.uploads.tsx:11`, `src/components/Masonries/files/UploadsBrowser.tsx`. | Add limit/offset browsing using `GET /files`; define whole-library sorting separately because the contract has no sort parameter. Reuse pagination across sections. | Shared |
| UP-02 | Blocked | Search is wired in the frontend, but the local backend ignores `search`, including in its cache key. `../../api/src/routes/v1/files.ts:48`. | Fix backend filtering, count, and cache semantics. Keep frontend API search. | Contract |
| UP-03 | Missing | File selection has no bulk action UI. `src/components/Masonries/files/FilesMasonry.tsx:33`, `src/components/Masonries/files/FilesList.tsx`. | Add selected-file delete and add/remove folder/tag flows. `POST /files/bulk-delete`, `/bulk-add-to-folders`, `/bulk-remove-from-folders`, `/bulk-add-to-tags`, `/bulk-remove-from-tags`; `/bulk-files-folders` can supply membership data. Share across file views. | Shared |
| UP-04 | Partial | Preview Share button has no handler. `src/components/Masonries/files/FilesMasonryModalToolbar.tsx:69`. | Implement copying the existing public file URL. Do not imply expiring/private file shares: no such file-share contract exists. | Local |
| UP-05 | Partial | Regenerate-thumbnail button has no handler; bulk regeneration absent. `src/components/Masonries/files/FilesMasonryModalToolbar.tsx:75`. | Wire `POST /files/{uuid}/regenerate-thumbnail` and `/files/bulk-regenerate-thumbnails`, feedback, refresh, and permission-aware controls. | Flow |
| UP-06 | Missing | Upload state is written to atoms, but no queue/progress/error/retry/cancel interface consumes it. Picker options explicitly contain no additional options. `src/store/uploads.ts:4`, `src/components/UploadFilesButton.tsx:19`, `src/utils/upload.ts:99`. | Add a shared queue with file identity and failure state; expose cancellation/retry through the transport. Consider session-based resume as UP-08 rather than silently assuming existing chunks support it. | Shared |
| UP-07 | Broken | Start fires per chunk; folder/tag dropzones append duplicate queue entries and mark completion for every chunk. The picker already deduplicates and checks the final chunk, but progress remains per chunk, not whole file. `src/utils/upload.ts:69`, `src/components/UploadFilesButton.tsx:33`, `src/components/Masonries/folders/FolderMasonryDropzone.tsx:38`, `src/components/Masonries/tags/TagMasonryDropzone.tsx:35`. | Centralize the repeated picker/dropzone upload lifecycle; one item per file, aggregate progress, completion only after final assembly, and visible failure. Also honor configured chunk size instead of the hardcoded 90 MiB. | Shared |
| UP-08 | Missing | Resumable upload-session and SSE integrations are unused. `src/utils/upload.ts:76`; no session/EventSource calls in frontend. | Evaluate `POST /upload-sessions`, `GET/DELETE /upload-sessions/{uuid}`, `PUT /upload-sessions/{uuid}/chunks/{index}`, and `GET /sse` as a deliberate transport upgrade. Defer until queue behavior is reliable. | Shared |
| UP-09 | Partial | Preview source records unresolved vertical-video/audio layout TODOs. `src/components/Masonries/files/FilesMasonryModal.tsx:207` and `:251`. | Reproduce with representative media before changing sizing/rendering. These are verification items, not browser-confirmed defects from this audit. | Local |

## Folders

Present: list, create, edit name/description/NSFW, view files, upload into a folder, and drop files onto folder cards. Editing currently covers all fields advertised by the folder PATCH body.

| ID | Status | Missing behavior / evidence | API and recommended approach | Profile |
| --- | --- | --- | --- | --- |
| FO-01 | Partial | Folder and folder-file search fields have no handlers. `src/components/Masonries/folders/FolderMasonryToolbar.tsx:18`, `src/components/Masonries/files/FilesMasonryToolbar.tsx:28`. | Wire query state and advertised search parameters; verify backend filtering rather than assuming the shared query schema means search works. Reuse the uploads browsing controls where applicable. | Shared |
| FO-02 | Missing | No folder delete, bulk delete, or purge flow; selection has no actions. `src/components/Masonries/folders/FolderMasonry.tsx:31`. | `DELETE /folders/{uuid}`, `POST /folders/bulk-delete`, `POST /folders/{uuid}/purge`. Keep deleting a container and deleting its contents explicitly distinct in confirmations. | Flow |
| FO-03 | Missing | Cannot add existing files to or remove them from a folder. Current dropzone uploads new files only. `src/components/Masonries/folders/FolderMasonryDropzone.tsx:22`. | Use `/folders/{uuid}/files/bulk-add` and `/files/bulk-remove` under the same folder prefix, or shared bulk membership endpoints from UP-03. | Shared |
| FO-04 | Missing | No share-link management or public shared-folder page. `src/routes/` has only authenticated folder routes; `src/utils/openapiSchema.ts:5693`, `:6162`. | Implement list/create/edit/revoke links with `/folders/{uuid}/share[/{shareUuid}]`, plus public metadata/files routes under `/folders/public/{shareIdentifier}`. Include the contract's access/expiry settings. | New |
| FO-05 | Missing | No collaborator management. `src/utils/openapiSchema.ts:5233`; no frontend caller. | List/update collaborators and remove individuals using `/folders/{uuid}/collaborators` and `/{collaboratorUuid}`. Respect owner/collaborator permissions in all folder controls. | Flow |
| FO-06 | Missing | No folder ZIP download. `src/utils/openapiSchema.ts:6429`; no frontend caller. | Add `GET /folders/{uuid}/zip`, including disabled-zipping and failure handling. | Flow |

## Tags

Present: list, creation with parent-tag selection, file browsing, and uploads into a tag. Parent selection is already implemented, so it is not a missing feature.

| ID | Status | Missing behavior / evidence | API and recommended approach | Profile |
| --- | --- | --- | --- | --- |
| TA-01 | Partial | Tag and tag-file searches are inert. `src/components/Masonries/tags/TagMasonryToolbar.tsx:18`, `src/components/Masonries/files/FilesMasonryToolbar.tsx:28`. | Same shared search work and backend verification as FO-01. | Shared |
| TA-02 | Missing | No rename, delete, or bulk delete. `src/components/Masonries/tags/TagMasonry.tsx:122` has a commented-out edit form. | `PATCH/DELETE /tags/{uuid}`, `POST /tags/bulk-delete`; PATCH currently supports name only. | Flow |
| TA-03 | Missing | No add/remove existing-file membership or multi-tag file search. `src/utils/openapiSchema.ts:3808`, `:3880`, `:1914`; no callers. | Reuse UP-03 for membership; add tag selection feeding `POST /search` with `tagUuids`. This endpoint searches by tags, not general free text. | Flow |

## Account and authentication

Update: the [account settings pass](account-settings.md) implements the unified modal, API-key creation/editing/deletion, passkey management/login, and public/invited registration. Password change is implemented against the updated `PATCH /api/v1/users/me` contract.

| ID | Status | Missing behavior / evidence | API and recommended approach | Profile |
| --- | --- | --- | --- | --- |
| AC-01 | Implemented | Password settings use `PATCH /api/v1/users/me` with validation and backend error feedback. | Authenticated browser verification remains. | Verification |
| AC-02 | Implemented | The refreshed contract returns a one-time secret; creation and copy-once UX are implemented. | See [account settings](account-settings.md). | Flow |
| AC-03 | Implemented | API-key name, enabled state, scope, and expiration editing are implemented. Metadata is preserved without a JSON editor. | See [account settings](account-settings.md). | Flow |
| AC-04 | Implemented | Passkey setup, list, rename, removal, and sign-in are implemented. | Validate against the deployment WebAuthn origin. | Flow |
| AC-05 | Implemented | Registration supports invitations, public settings, confirmation, and session forwarding. | See [account settings](account-settings.md). | Flow |
| AC-06 | Broken | Zero quota hides quota UI; unlimited quota feeds a negative denominator into a percentage marker. `src/routes/_default._dashboard.account.tsx:83`. | Render finite, zero, and unlimited quota states separately. | Local |

## Administration

Present: settings form, users list/create/purge implementations, roles list/create/permission/quota editors, all-files/quarantine lists, and IP-ban create/list/unban/purge/file browsing implementations. The caveats below prevent treating these as complete.

| ID | Status | Missing behavior / evidence | API and recommended approach | Profile |
| --- | --- | --- | --- | --- |
| AD-01 | Broken | Settings action serializes every value as a string. Unchecked switches are omitted; array values are flattened into text. `src/actions/editSettings.ts:15`, `src/components/tables/SettingsForm.tsx:28`. Contract and local backend require booleans/numbers/arrays. | Build a typed payload, explicitly include false values, add array editing, and pending/success feedback. Current implementation can fail validation or leave toggles unchanged. | Flow |
| AD-02 | Partial | Assign roles dialog displays a TODO and calls `createRole`; it never assigns roles to its user. `src/components/dialogs/roles/AssignRolesDialog.tsx:22` and `:90`. | Implement current-role selection and `PUT /users/{uuid}/roles`; refresh affected user data. | Flow |
| AD-03 | Blocked / Broken | Enable/disable user actions only invalidate routes and return success. Both menu entries always appear. `src/actions/enableUser.ts:5`, `src/actions/disableUser.ts:5`, `src/components/tables/UserTable.tsx:48`. Local user PATCH is commented out at `../../api/src/routes/v1/users/root.ts:72`. | Disable misleading actions now if selected for work; agree and implement a backend state-change endpoint before enabling them. | Contract |
| AD-04 | Missing | No user detail/file page or impersonation workflow. `src/components/tables/UserTable.tsx:46`; `src/utils/openapiSchema.ts:3195`, `:310`. | Add user details/files through `GET /users/{uuid}` and `/files`; separately implement start/stop impersonation with cookie handling and a persistent return-to-admin control. | New |
| AD-05 | Missing | Roles cannot be renamed or deleted. `src/components/tables/RolesTable.tsx:61`. | Wire `PATCH/DELETE /roles/{uuid}`, surfacing backend restrictions on protected/in-use roles. | Flow |
| AD-06 | Missing | All-files lacks anonymous filter and moderation actions; quarantine has no restore flow. Both reuse the ordinary file toolbar. `src/routes/_default._dashboard.admin.files.tsx:12`, `src/routes/_default._dashboard.admin.quarantine.tsx:49`. | Wire the `anonymous` filter, single/bulk quarantine and unquarantine endpoints, reason display, and shared bulk deletion. Show relevant owner/moderation context; existing information sheet does not render it. | Shared |
| AD-07 | Missing | `/admin/invites` is linked but has no page. `src/components/Sidebar.tsx:34`, `src/utils/openapiSchema.ts:1107`, `:4980`. | Build list/create/edit-expiry/revoke and invite-link copy using `GET/POST /invites`, `GET/PATCH/DELETE /invites/{uuid}`. Link redemption to AC-05. | New |
| AD-08 | Blocked | `/admin/statistics` is linked but absent; no statistics endpoint in this contract. `src/components/Sidebar.tsx:35`. Original uses `admin/service/statistics` in `../chibisafe/packages/next/src/app/dashboard/admin/statistics/page.tsx:25`. | Define the replacement statistics API before porting charts. `/debug` is not a documented substitute. | Contract |
| AD-09 | Missing | No audit-log page or navigation despite an API. `src/utils/openapiSchema.ts:40`. | Build a paginated/filterable `GET /audit-logs` viewer for the authorized audience. | New |
| AD-10 | Missing | Ban reason cannot be edited after creation. `src/components/tables/IpBanTable.tsx:47`. | Wire `PATCH /ip-bans/{uuid}` for the supported editable fields. | Local |
| AD-11 | Broken | User/IP action dialogs are mounted once per row, but share only an action-name atom. Selecting one action makes every matching row dialog open; there is no selected-record identity. `src/components/tables/UserTable.tsx:63`, `src/components/dialogs/users/purgeUserDialog.tsx:32`, `src/components/tables/IpBanTable.tsx:65`, `src/components/dialogs/bans/unbanIpDialog.tsx:32`. | Store action plus target UUID and render one dialog for that target. API-key deletion already demonstrates selected-ID state. Verify destructive confirmations target the selected row. Browser behavior still needs reproduction. | Shared |
| AD-12 | Partial | Several destructive dialogs discard mutation errors instead of rendering them, so backend rejection gives no useful explanation. `src/components/dialogs/users/purgeUserDialog.tsx:15`, `src/components/dialogs/bans/unbanIpDialog.tsx:15`. | Surface action errors consistently and retain the target/confirmation state for retry. Include ban purge and file delete in the same audit when implementing. | Shared |

## Missing product sections and integrations

| ID | Status | Missing behavior / evidence | API and recommended approach | Profile |
| --- | --- | --- | --- | --- |
| PR-01 | Blocked | `/snippets` is linked but absent. No snippet endpoints in the current spec despite snippet permission flags. `src/components/Sidebar.tsx:13`, `src/utils/openapiSchema.ts:7271`. Original list/create/detail flow exists in `../chibisafe/packages/next/src/app/dashboard/snippets/`. | Agree snippet contracts before porting list/search/create/view/edit/delete/share behavior. Permission flags alone do not establish backend support. | Contract |
| PR-02 | Blocked | Short URLs and admin short-URL management have neither routes nor navigation nor current API endpoints. Original pages exist under `../chibisafe/packages/next/src/app/dashboard/links/` and `admin/links/`. | Confirm parity scope and contracts before porting link creation/list/edit/delete and administration. | Contract |
| PR-03 | Implemented | Tools exports a ShareX `.sxcu` Blob after API-key entry. Extension/iOS links have external-link icons. | See [ShareX configuration](sharex.md). Current keys are one-time secrets; export uses a saved key. Windows ShareX upload remains unverified. | Flow |
| PR-04 | Missing | `/` is still the starter page; no public/anonymous upload experience. `src/routes/_default.index.tsx:1`. Logo navigates there. | Decide public landing vs dashboard redirect; public upload work should respect `anonymousUploadsEnabled` and use the existing upload API. Landing replacement is local work; full public upload is a separate flow. | Flow |

## Shared completion work

| ID | Status | Missing behavior / evidence | Recommended approach | Profile |
| --- | --- | --- | --- | --- |
| SH-01 | Missing | Folder/tag/file collections cap at 1,000; user/role/ban/key loaders use API defaults with no pagination. Counts are generally unused. Example: `src/routes/_default._dashboard.admin.users.tsx:11`, `src/routes/_default._dashboard.folders.tsx:13`. Parent-tag picker also loads only the default batch. | Shared pagination, URL query state, accurate counts, and picker pagination. Coordinate with UP-01 instead of implementing each section independently. | Shared |
| SH-02 | Partial | Admin navigation and controls are unconditional; dashboard guard only checks cookie presence. `src/components/Sidebar.tsx:25`, `src/routes/_default._dashboard.tsx:8`, `src/lib/session.functions.ts:6`. | Load current-user permissions, condition navigation/actions, handle expired sessions and forbidden pages. Backend authorization remains authoritative; this is not evidence of a backend access-control bypass. | Shared |
| SH-03 | Partial | Many loaders discard API errors and grids/tables render missing data as empty. `src/routes/_default._dashboard.folders.tsx:11`, `src/components/Masonries/folders/FolderMasonry.tsx:203`, `src/components/tables/UserTable.tsx:28`. | Distinguish empty, loading, missing resource, forbidden, connection failure, and retry. Reuse the explicit uploads-browser states. | Shared |
| SH-04 | Partial | Server API reads do not forward rotated session cookies. `src/lib/openAPIServer.ts:8`; [authentication notes](authentication.md). | Carry backend cookie updates through server responses consistently with existing login/logout/proxy behavior. | Shared |
| SH-05 | Partial | No responsive dashboard sidebar pattern; folder/tag mobile actions depend on hover-reveal classes. `/admin` breadcrumbs point to an absent route. `src/routes/_default._dashboard.tsx:19`, `src/components/Masonries/folders/FolderMasonry.tsx:116`, `src/routes/_default._dashboard.admin.users.tsx:31`. | Add usable small-screen navigation/actions and valid breadcrumb destinations. Verify touch and keyboard behavior with real browser checks before calling the layout complete. | Shared |

## Contract blockers to resolve separately

- UP-02: advertised file search is ignored by the inspected backend.
- AC-01: password change is implemented; live authenticated verification remains.
- AD-03: user enable/disable has no active endpoint in the inspected contract/source.
- AD-08, PR-01, PR-02: statistics, snippets, and short URLs lack replacement contracts.

No generated schema edits or regeneration were performed. These blockers do not block independent work such as existing-key editing, invites, role assignment, folder sharing, or moderation.

## Discussion and follow-up

Choose delivery priorities using the IDs above. Recommended dependency ordering, not an assigned priority list: settle shared selection/dialog/pagination patterns before reusing them; finish typed settings and reliable upload state before extending those flows; implement backend-blocked features only after their contracts are usable. Keep implemented behavior and remaining gaps updated in the existing feature documents as work lands.

Original-product references were inspected locally, including snippets, links, statistics, the ShareX generator, and the existing uploads/authentication reference notes. This inventory deliberately excludes developer-only documentation/debug endpoints from the product backlog. The unused `/bulk-upload` endpoint is an alternative transport, not missing multi-file selection: the picker already accepts multiple files. Its generated JSON body and local multipart implementation also need reconciling before adopting it. It does not equate every unused API endpoint with a required dashboard page.
