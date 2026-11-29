# Folders

## User behavior and routes

`/folders` lists folders with 50-item pagination, selection, creation (name, description, NSFW), and single/bulk deletion. Cards open on touch and keyboard as well as desktop. The parent route renders its nested detail route rather than swallowing `/folders/$uuid`.

`/folders/$uuid` supports paginated/searchable file browsing, masonry/list switching, server-side sorting, uploads and drop targets, and a single Settings entry beside the upload controls. Settings contains owner edits, deletion, purge, ZIP download, share links, and collaborators. Sharing and destructive confirmations open nested dialogs; closing them returns to the still-mounted settings form, preserving unsaved edits. Non-owners get ZIP download and Leave folder in settings. The filename-only add/remove-file dialogs are no longer exposed on the folder page; file membership is managed through thumbnail selection and file information. Deleting a folder keeps files; purge deletes the folder and the current owner's files in it from all collections, retaining other owners' files. Destructive operations require confirmation and show backend errors. File operations are shared with uploads.

`/share/$shareIdentifier` is outside the session-guarded dashboard. It loads public folder metadata and a paginated file list, handles unavailable/expired links, and opens public media. It does not expose account mutations or administrative metadata. NSFW folders blur previews behind an acknowledgement gate; links are inert and hidden from assistive technology until revealed. Copying a share link uses the frontend origin.

## Operation coverage

Public folder metadata is loaded anonymously on the server and reused by the browser query. Initial HTML includes folder-specific sharing cards, with generated 1200 × 630 album cards containing the name and file count, covers where available, and baked-in NSFW concealment. Missing/expired links return 404. Public shares are crawlable, while direct media is excluded from indexing and known AI crawlers are denied. See [Sharing metadata and crawler controls](sharing-metadata.md).

All paths below start with `/api/v1`.

| API | Frontend flow |
| --- | --- |
| `GET/POST /folders` | Browse/page and create |
| `GET/PATCH/DELETE /folders/{uuid}` | Detail, owner settings, delete one |
| `POST /folders/bulk-delete` | Delete multiple selected folders |
| `GET /folders/{uuid}/files` | Initial route data |
| `POST /search` with `folderUuid` | Scoped file browsing, search, and sorting |
| `POST /file-memberships` | Add/remove selected files in one or more folders |
| `GET /files/{uuid}` | Lazy folder membership display; at most four concurrent requests |
| `POST /folders/{uuid}/purge` | Delete folder and owned contents |
| `GET /folders/{uuid}/zip` | Same-origin authenticated ZIP link |
| `GET/POST /folders/{uuid}/share` | List/create public links |
| `PATCH/DELETE /folders/{uuid}/share/{shareUuid}` | Change/clear expiry and revoke |
| `GET/PUT /folders/{uuid}/collaborators` | List/add collaborators by username |
| `DELETE /folders/{uuid}/collaborators/{collaboratorUuid}` | Remove a collaborator or leave a shared folder |
| `GET /folders/public/{shareIdentifier}` and `/files` | Public share page |

## Permissions and implementation

The backend remains authoritative. Owner-only management is conditioned on `isOwner`; link creation additionally respects `canCreateFolderLinks`. Uploads use `canUploadFiles`. Non-owners can leave collaboration. Collaborator entry accepts a username; removal still uses the user UUID. There is no normal-user directory endpoint, so entry does not offer autocomplete or expose the admin user list.

Shared code lives in `src/components/library/CollectionBrowser.tsx`, `CollectionActions.tsx`, `EntityPicker.tsx`, `FolderManagement.tsx`, and `src/actions/library.ts`. Existing create/edit dialogs remain in use. Server mutations validate commands, forward the session through `openAPIServer`, and refresh query/route data. Partial membership failures remain visible after successful changes are refreshed.

## Reference and remaining anomalies

The original album settings/bulk action flows in `../chibisafe/packages/next/src/actions/AlbumSettingsDialogActions.ts` and `BulkActions.ts` informed deletion, purge, and membership behavior. New folder-share/collaborator contracts govern this implementation rather than the old album API.

ZIP uses native streaming navigation rather than buffering large archives into browser memory; the backend controls the download/error response.

## Verification

TypeScript, Biome, and production build are checked for this pass. Browser tests against a local fixture API exercised folder detail routing, creation/list refresh, adding/removing files, multiple-folder assignment, partial failure reporting, share creation/expiry editing, collaborator add/remove, public access without a session, purge confirmation/navigation, and mobile bounds. No real backend records were mutated. Actual archive generation, expiry enforcement, and two-user authorization/cache behavior still require backend integration verification.

Collection creation remains in the list toolbar. Folder-name search and sorting use the folder list API. Public shares retain pagination only, as their API exposes no search or sort parameters. Selecting a card opens the shared bottom selection bar; Select all applies to the current page. Bulk actions live in its Actions menu. File memberships can also be edited directly through searchable inputs and removable pills in the preview information sheet.

## Creation request isolation

Folder creation returns after the create API call. It no longer imports the router or waits for a global route invalidation (which reloaded account data unrelated to creating a folder). The dialog refreshes the library query cache after success. Server-side API requests have a 30-second deadline, including response-body reads; the create RPC also has a 35-second client deadline and catches transport failures.

Failed submissions retain the controlled name, description, and NSFW fields. No automatic retry is made because a timed-out write may still have completed. The timeout message asks the user to check the folder list before retrying.

A fixture reproduces a nonresponding create endpoint and verifies bounded failure, independent dashboard loading, retained input, retry, and refresh. The original HTTP/1 fixture missed the actual freeze: on Node 26, a pending/open SSE response in the shared HTTP/2 fetch pool blocked folder POSTs and the account GET needed for reload. An HTTPS/HTTP/2 reproduction confirmed this. SSE now uses a dedicated HTTP/1.1 dispatcher in `eventStreamFetch.server.ts`. The regression test checks ordinary HTTP/2 POST/GET requests both before SSE headers arrive and while its body remains open. No backend code was changed.

## Presentation

Folder cards fill their masonry columns with an 8px gutter and gain no hover border. Covers and placeholders have a 224px minimum height to preserve room for controls; see [full-width library cards](uploads-browser.md#full-width-library-cards). On owner cards, the name and file count lift 56px while Settings slides up from the bottom into the cleared space over 200ms. The Settings button spans the card width with 16px side insets. Keyboard focus reveals the same controls; devices without hover keep Settings visible and the text raised. Reduced-motion preferences disable these transitions. Non-owner cards have no settings reveal. Selected outlines remain. Card presentation lives in `CollectionCard.tsx` and the settings trigger in `FolderEditDialog.tsx`. Detail-page Settings sits beside Upload files in the shared header. API permissions are unchanged.

The detail toolbar uses Home / Folders / folder name. File and folder masonries render directly at content width without an enclosing card. Folder/tag selectors load all collection pages and filter dropdown options locally. Folder file search uses the folder scope on `/search`; folder-name list search uses the `query` parameter on `GET /folders`.

## Completion pass

Owner settings expose Add existing files and Remove files. Failed edits retain their draft, sharing expiry uses local date/time with UTC transport, and the file toolbar supports type/date and tag filtering within the folder. See [completion pass](library-completion.md).

## Sharing dialog refresh

Share and collaborator mutations invalidate only the affected folder's share or collaborator query. They do not reload the collection route: that changed the collection query key, temporarily unmounted the masonry, and closed its settings/sharing dialogs. Other library mutations retain their existing refresh behavior. Local browser fixtures verify that creating and revoking a share updates the sharing list while preserving both dialogs. Backend revocation/cache enforcement remains a separate integration concern.

## Folder discovery and public masonry

`/folders` has a clearable, debounced search input and Newest first, Oldest first, Name A–Z, and Name Z–A sorting alongside Create folder in one toolbar row. Search and sorting run on `GET /api/v1/folders` with `query`, `sort`, `limit`, and `offset`; changing either resets pagination and selection. These are the current generated contract's complete folder-list query options. Tag-list behavior is unchanged.

Public shares render `PublicFilesMasonry` directly on the page, with the uploads masonry's responsive column counts and gutters. Images use generated WebP thumbnails; missing/failed thumbnails fall back to a filename and file icon. All items open their media URL in a new tab. Public items have no selection or file-management controls. The public response does not expose thumbnail versions, so these URLs cannot use the authenticated listing's version token.

NSFW shares display a centered explanation and “Acknowledge and show files” button over a blurred, height-limited masonry. Concealed file links cannot receive keyboard focus or clicks. Acknowledgement lasts through pagination for this mounted share, resets on reload or changing shares, and is a presentation preference rather than an authorization boundary. Both ends of the public list have pagination and errors remain retryable.

Local browser fixtures cover query/sort request parameters, public thumbnail links, NSFW concealment/reveal, pagination, and mobile overflow. They do not establish staging search semantics or public-link access enforcement.

## ZIP downloads and access presentation

Folder Settings keeps ZIP download and Sharing and collaborators visible, with membership and destructive actions under Folder actions. Existing confirmations remain. Sharing uses accessible Share links and Collaborators tabs with flat rows, replacing nested cards. Collaborators show usernames and dates added; entry uses `PUT /folders/{uuid}/collaborators` with `{ username }`, trimmed server-side. Removal continues to use the user UUID. A removal confirmation explains that files remain.

ZIP permission belongs to each share link (`FolderShare.allowZipDownload`), not the folder PATCH contract. Creating/editing a link exposes Allow ZIP download only when `GET /settings` confirms both `zippingEnabled.value` and `publicZipDownloadsEnabled.value`. Hidden controls omit the field on save so editing expiry does not erase an existing permission. New links default to no ZIP permission. Settings failures are retryable. Both settings will be public in the upcoming backend deployment, as confirmed by the project owner. The UI reads their values without restricting account roles and will enable the control once the response includes both enabled switches. Missing values fail closed until deployment. See [collaborator API investigation](folder-collaboration.md).

The public header offers Download ZIP only when public metadata returns `canDownloadZip: true`, after NSFW acknowledgement where applicable. It targets `GET /folders/public/{shareIdentifier}/zip`. Authenticated and public download links share React Aria button styling and native download navigation, preserving streaming and avoiding the application router. Authenticated ZIP is hidden when settings explicitly disable it; when settings are private the endpoint remains authoritative.

Verification for this change: TypeScript, repository Biome check, and production build passed. Build reports dependency `use client` directive warnings. Browser automation was unavailable; visual layout, archive responses, and two-user behavior were not integration-tested in this pass.

## Collaboration UI with the existing API

Folder file masonry and list items show Shared only when the viewer-relative `isOwner` field is false, independently of the file-details preference. File information explains non-ownership. Owned files and unknown ownership receive no label or reserved ownership row. These labels do not claim who uploaded or attached a file, and no usernames are inferred from the roster. Public shares and other collection card layouts do not gain ownership badges.

The owner-only Collaborators tab includes the current owner, collaborator usernames and dates, immediate-access guidance, and a username form with Enter submission. Case-insensitive checks identify self-adds and existing collaborators; requests remain disabled until the roster and current user load. Pending requests disable username editing and duplicate submissions. Backend errors retain the draft. Removal identifies the username and explains retained files and public links; leaving uses its own title, action, and explanation. Existing API permissions and scoped query invalidation are preserved. No backend or generated schema changes are required.

Folder and tag grids now share `CollectionCard`, with the same hover animation and no hover border or scale. Their checkbox surface and selected accent ring come from the same `SelectableCard`/`CardSelectionCheckbox` components as uploads. Stable masonry render components preserve mounted cards and hover state when toggling selection. See [shared library cards](component-library.md#shared-library-cards).

Folder covers always display the static WebP thumbnail, including video covers. `CollectionCard` does not mount a video preview for folders, so hovering cannot change the cover's aspect ratio. Covers now fill the column and retain a smaller minimum height for controls. Tag-cover and file-masonry video previews also fill their columns; no API or permission changes are needed.
