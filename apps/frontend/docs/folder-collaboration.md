# Folder collaboration API investigation

Inspected the generated frontend contract and local backend source on 2026-09-28. These are source findings, not verification of the deployed backend. No backend files or generated types were changed.

## Current contract and behavior

- `PUT /folders/{uuid}/collaborators` accepts either `{ username }` or `{ uuid }`. Only the folder owner can add users. The backend lowercases usernames, rejects self-add and unknown users, and ignores duplicate membership inserts. Access is immediate; there is no invitation/acceptance step. The frontend now uses usernames and retains input on errors.
- `GET /folders/{uuid}/collaborators` is owner-only. It returns nullable `{ uuid, username }` user references and membership timestamps, excluding the owner, newest first. There are no collaborator roles or pagination parameters.
- `DELETE /folders/{uuid}/collaborators/{collaboratorUuid}` expects a user UUID. Owners can remove collaborators; collaborators can remove themselves but not others. It deletes membership only, retaining files. It bumps the affected user's folder/file revisions.
- Folder membership permits users to add only their own files. Owners can detach any folder file; collaborators can detach only their own. Detaching is distinct from deleting the underlying file. Uploads remain subject to upload authorization and folder membership.
- Normal file listings provide `isOwner` relative to the current viewer, not an uploader identity. The collaborator list cannot reliably tell which member uploaded a given file. Public sharing should not expose account identities merely to support authenticated attribution.

Sources: [collaborator routes](../../../api/src/routes/v1/folders/collaborators.ts:40), [membership authorization](../../../api/src/util/fileMemberships.ts:90), [folder file mapping](../../../api/src/routes/v1/folders/files.ts:98), [file schema](../../../api/src/schemas/files.ts:24), [upload authorization](../../../api/src/routes/v1/upload.ts:47).

## Implementation decisions and API limits

### ZIP settings visibility

The project owner confirmed both ZIP switches will be public in the upcoming backend deployment. The frontend treats `GET /settings` as the source of public ZIP availability, enabling the per-link checkbox when both switch values are true. It has no role check and needs no frontend deployment change when the backend begins returning these values. Until then, missing values fail closed. Existing share permissions are preserved when the control is hidden. No backend capability endpoint is needed for this implementation; generated types are not edited by agents.

### Distinguishing collaborator files

Problem: [folder file mapping](../../../api/src/routes/v1/folders/files.ts:98) exposes only `isOwner`. For a collaborator, a non-owned file may belong to the folder owner or another member. Calling every such item a collaborator upload would be inaccurate. Membership also allows attaching previously uploaded files, so ownership is not evidence of who added it to this folder.

| Option | Effort | Risk | Other-code impact | Maintenance |
| --- | --- | --- | --- | --- |
| Show “Shared” only for non-owned files | Small frontend change | Low, but no named attribution | Authenticated cards/list/info sheet | Low |
| Return a nullable owner reference and show “Owned by username” | Medium backend/schema/frontend change | Account visibility must follow folder access | Folder/search/file response mappings and UI | Moderate, shared mapping needed |
| Record added-by membership provenance | Larger database/API/UI change | Existing membership history is unavailable | Membership writes, uploads, queries, migrations | Higher |

Decision: use “Shared” only when the existing `isOwner` field is explicitly false. Folder file cards and lists show this label and authenticated file details explain non-ownership. Owned files and undefined ownership produce no label or empty ownership row. No local ownership filter is added because filtering one page would misrepresent the server total. Named attribution and owner filtering require API support and are outside the frontend-only scope. Keep “uploaded by” and “added by” labels out until the backend represents those facts explicitly. Do not infer attribution from the current collaborator roster: removed collaborators can still own files in the folder.

### Collaborator visibility and roles

Problem: [collaborator GET authorization](../../../api/src/routes/v1/folders/collaborators.ts:145) permits only owners to see the roster. The response contains no role field, and PUT grants immediate access without acceptance.

| Option | Effort | Risk | Other-code impact | Maintenance |
| --- | --- | --- | --- | --- |
| Keep owner-only roster and immediate access | None beyond shipped explanation | Members cannot see who else has access | None | Low |
| Allow members to read a minimal roster including owner | Small/medium backend/frontend change | Reveals co-members to each other | GET authorization/schema and member UI | Low/moderate |
| Add invitations and viewer/contributor roles | Large | Changes authorization semantics across routes | Database, acceptance flow, uploads, membership and download checks | High |

Decision: retain the owner-only roster supported by the current API. Show the current owner separately, then collaborator usernames and dates added. Explain immediate access and management permissions. Username entry supports Enter, disables submission during loading/mutations, and identifies self-adds and existing members case-insensitively. The backend still handles unknown usernames and concurrent membership changes. Member-readable rosters, roles, and invitations are outside this frontend-only scope.

### Removal expectations

Problem: [collaborator deletion](../../../api/src/routes/v1/folders/collaborators.ts:235) retains file membership. Revoking collaboration does not revoke separately distributed public links or media URLs.

| Option | Effort | Risk | Other-code impact | Maintenance |
| --- | --- | --- | --- | --- |
| Keep membership-only removal with explicit copy | Small, implemented | Users must manage share links separately | Confirmation text only | Low |
| Offer a separate “detach their files” action | Medium, needs owner attribution | May remove more content than intended without preview | API batching and selected-file preview | Moderate |

Recommend the current explicit removal copy. If detaching is added later, show the exact affected files and retain separate confirmation. Do not silently delete files when removing a collaborator.

## Frontend implementation

`FolderManagement.tsx` now separates Share links and Collaborators with accessible tabs, uses flat rows, displays collaborator dates, and accepts usernames. `library.ts` validates add-by-username and remove-by-UUID as separate commands and forwards optional share ZIP permission. Query invalidation remains scoped to the affected roster/share list so open settings drafts survive.

Focused collaboration validation/ownership tests, TypeScript, Biome, and production build pass. Browser automation was unavailable, so keyboard focus in nested dialogs, mobile layout, actual ZIP downloads, and deployed two-user authorization remain integration checks.

## Shared file selection and information

On `/folders/$uuid`, selection follows file ownership, not folder ownership. Collaborators can still select their own files. Files owned by another account have no selection controls in the masonry grid and cannot be selected in the list, including keyboard and select-all operations. File managers retain selection for moderation. Shared files remain previewable even while other files are selected. A page with no eligible files has no list selection controls. The legacy mobile selection toggle is hidden when no eligible files are loaded. The Actions menu is omitted when there are no permitted actions.

`FileInformationContent.tsx` calls `GET /api/v1/files/{uuid}` only when `isOwner` is explicitly true. The backend checks file ownership at this endpoint, including for administrators; folder membership alone does not grant access. Non-owners use the collection/search response, do not render Folders/Tags, and ignore cached owner details and errors. Original Filename, File hash, and IP address show disabled “Unavailable” fields when the listing omits or redacts them. Available values remain readable and copyable.

Key files: `utils/fileSelection.ts`, `FilesMasonry.tsx`, `FilesList.tsx`, `UploadsBrowser.tsx`, `FilesMasonryToolbar.tsx`, `FileActions.tsx`, and `FileInformationContent.tsx`. No backend or generated schema changes. The original frontend's `packages/next/src/components/FileDialogInformation.tsx` also avoids fetching membership data in admin/public/quarantine contexts; this frontend additionally checks per-file ownership to match the current backend contract.

Regression tests cover shared-list preview availability and ignoring cached owner metadata. Browser verification uses an isolated backend with mixed owned/shared files; deployed multi-account verification remains separate.
