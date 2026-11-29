# User, invite, role, and file administration

## Users and invites

The Users actions dropdown uses the shared menu's card background, floating shadow, rounded items, and visible hover/keyboard focus states. Menu styling follows the app theme on desktop and in the mobile drawer.

`/admin/users` has Users and Invites tabs. `?section=invites` links directly to invitations; `/admin/invites` redirects there. The separate sidebar link is removed. Tabs and the context-sensitive New user/New invite button share a single panel header; there is no empty header card.

User creation posts to `/api/v1/users` and invalidates the active router instance through `useRouter`, awaiting its refresh before closing. User actions hold one selected user and action at table level, replacing the former global dialog identifier shared by every row. Role assignment uses a checkbox list populated by `GET /api/v1/roles` and replaces assignments with `PUT /api/v1/users/{uuid}/roles`. Disable/enable uses `PATCH /api/v1/users/{uuid}` with `banned`. Purge posts to `/api/v1/users/{uuid}/purge` and removes files, folders, and tags while retaining the account. Mutations show backend errors, prevent repeat submission, and refresh admin and library query data.

Disabled accounts are hidden by default. The Users toolbar has a **Show disabled accounts** switch that includes them again, retaining their Disabled label and Enable user action. The result summary follows the visible list. The switch is saved in browser local storage through `showDisabledAccountsAtom` in `store/userSettings.ts`, retaining both On and Off across user-detail navigation, tab changes, mutations, and reloads. Enabling or disabling an account immediately updates the filtered list. A hint explains hidden accounts. It does not appear on the Invites tab. Disabled users remain accessible through their detail URLs.

The Users table uses fixed layout with explicit UUID, username, and action widths, so toggling disabled accounts does not resize columns. Long usernames and role labels wrap within their cells. On narrow screens, the table scrolls horizontally within its existing container. `components/admin/RolePills.tsx` renders assigned roles with the same accent pills in the table and user overview, including an explicit empty state for unassigned accounts.

An isolated Chromium check verifies saved On/Off values across browser Back, All users links, Users/Invites tabs, and reloads; matching pill styles between list and overview; exact column widths before and after filtering; long usernames and role labels; and contained table scrolling at 390px and 320px. It also verifies that hovering or clicking plain cells does not highlight or navigate the row, while username keyboard activation and the Actions menu remain functional.

`usersQueryOptions` loads the complete user list through `utils/adminUsers.ts`, requesting 100 users at a time with `limit` and `offset`. It shares the identity-scoped admin cache with role membership inspection. The API exposes no disabled-account filter or role member aggregate, so filtering and membership grouping happen after all pages load. Cancellation and API errors propagate; incomplete pagination fails instead of presenting partial totals. Large instances would benefit from backend filtering and aggregate/member endpoints.

### User overview

The username link opens `/admin/users/<uuid>` with mouse or keyboard activation. User rows have no navigation action or hover highlight; clicking the UUID, roles, or unused cell space leaves the list in place. The Actions menu keeps its own interactions. Role member usernames link to the same page and close Administration. Legacy `/admin/users?user=<uuid>` links redirect to the detail page. The parent Users loader and table do not mount on a detail route. Direct requests require `canManageUsers`; the backend remains authoritative.

The overview shows username, UUID, enabled/disabled status, creation and last account-update timestamps in UTC, assigned roles, storage used, storage quota, remaining storage, and total owned file count. Storage uses the existing decimal byte formatter. Unlimited quotas display Unlimited without a progress bar. Finite remaining storage never becomes negative; over-quota accounts show the excess separately. Zero quotas avoid division by zero. Storage/file totals include quarantined uploads and count file metadata sizes, not thumbnails or physical disk capacity.

Data comes from the generated API contract and inspected sibling backend:

- `GET /api/v1/users/{uuid}` supplies account identity, dates, status, and roles under `canManageUsers`.
- `GET /api/v1/users/{uuid}/roles` supplies effective permissions, effective quota, used storage, and file count under `canManageRoles`. Permissions are the union of assigned roles; the largest quota applies, or Unlimited if any role is unlimited.
- Administrators with only `canManageUsers` obtain storage/file totals from the shared complete `GET /api/v1/users` list. They do not request the protected roles endpoint or see Assign roles. Effective permissions have an explicit unavailable explanation. This fallback may fetch all users on a direct visit because the individual profile endpoint omits totals; a backend summary endpoint with user-management authorization would remove that cost.
- `GET /api/v1/audit-logs?actorUuid=<uuid>&limit=5&offset=0` supplies the five latest recorded actions performed by this user. It does not claim to include all changes made to this account by other admins. Audit data is discarded on unmount.

Identity, storage/permissions, and recent actions have independent loading and error/retry feedback. Missing users show the backend error and a route back to Users. Refresh reloads the available overview queries. Actions reuse the list's existing role assignment, disable/enable, and purge confirmation dialogs; mutations invalidate both the list and detail queries. A link to the separate user-filtered All files page appears only for file managers. The overview does not fetch or render file listings.

The original frontend's user detail page displayed uploaded files. This overview is an intentional behavior change requested for the replacement frontend. Other users' sessions, passkeys, API keys, and last-login timestamps are not exposed by the current administration endpoints and are not inferred from account update dates or audit events.

Key files: `routes/_default._dashboard.admin.users.$uuid.tsx`, `components/admin/UserOverview.tsx`, `components/admin/UserActionsMenu.tsx`, `utils/adminNavigationQueries.ts`, and `utils/adminUsers.ts` under `src/`. The generated schema is unchanged.

Focused tests cover preserved user-list storage/file totals and remaining-space calculations for finite, unlimited, zero, large, and exceeded quotas. Browser checks against an isolated fixture cover direct visits without parent-list/file requests, username and keyboard navigation, linked disabled role members, role and account mutations refreshing the overview, legacy redirects, error recovery, empty roles/audit results, users-only management permissions across API pages, and the nested route permission guard. The overview fits 390px and 320px widths, including a maximum-length username. A Node production-server smoke check also verified overview hydration, table actions without navigation, deep-linked role members dismissing Administration, and missing-user feedback. No live backend data is changed.

### Invitations

Invites support all operations exposed by the generated contract:

- `GET /api/v1/invites`: list metadata, creator, redeemer, timestamps, and status.
- `POST /api/v1/invites`: create with a future expiry or explicit `null` for no expiry. The response includes a one-time `inviteCode`.
- `GET /api/v1/invites/{uuid}`: retrieve the same metadata for one invitation. The table already displays this metadata, so it does not need an extra detail request.
- `PATCH /api/v1/invites/{uuid}`: edit expiry; redeemed and revoked invitations cannot be edited. Expired, unused invitations can be extended.
- `DELETE /api/v1/invites/{uuid}`: revoke an unused invitation, retaining history. This is not hard deletion.

The New invite popover offers 1 day, 7 days, 30 days, or Never and a Create invite button. Its success state shows `/auth/register?invite=...` once with a copy button and manual-copy fallback. The code stays in component state, never in the query cache. Escape and outside dismissal are blocked while this one-time result is visible; Done closes it. Existing invites cannot recover their original codes. Date inputs use local time and send ISO timestamps. Redemption and revocation take precedence over expiry in the status display.

The backend enforces `canManageUsers` for user and invite operations; role listing additionally follows its backend authorization. Denied requests are surfaced. Client-side state never substitutes for backend permission checks.

Key files: `components/admin/InvitesSection.tsx`, `components/tables/UserTable.tsx`, `components/dialogs/users/UserActionDialog.tsx`, `components/dialogs/users/createUserDialog.tsx`, `components/dialogs/ManagementDialog.tsx`, `hooks/useAdminMutation.ts`, and `utils/management.ts` under `src/`.

## Roles

The Roles panel displays the enabled permission count with a keyboard-accessible disclosure for the complete set. Actions wrap horizontally, and role rows fit the administration modal on narrow screens. Quotas and counts use tabular numerals. Edit quota starts with the current value, accepts a decimal amount in MB, GB, or TB (decimal units matching `formatBytes`), and offers Unlimited. Its `StorageSizeField` is shared with instance settings. `quotaBytes` validates and converts to integer bytes; Unlimited sends -1. Zero is preserved. `DELETE /api/v1/roles/{uuid}` requires confirmation, surfaces backend errors, and refreshes the active route. Built-in `admin` and `user` roles are identified and cannot be deleted. The backend also prevents removing the last management access. Deleting a role affects its members' effective permissions and quota.

Each role also shows a member count. Expanding it lists usernames alphabetically as links to their user overview, with a Disabled label where applicable. Totals include disabled accounts and users with multiple roles appear under each assigned role. Unassigned roles show zero members with an empty-state message. Memberships come from the complete `GET /api/v1/users` response, grouped by role UUID. This additionally requires `canManageUsers`; roles-only administrators see an explanation and no user-list request is made. Loading and error/retry states keep role editing available and never substitute zero for unavailable memberships. Role assignments and account mutations invalidate the shared admin cache.

Key files: `components/tables/RolesTable.tsx`, `components/dialogs/roles/SetRoleQuotaDialog.tsx`, `components/ui/StorageSizeField.tsx`, `utils/storageQuota.ts`, `utils/adminUsers.ts`, and `components/dialogs/roles/DeleteRoleDialog.tsx`. The backend requires `canManageRoles`.

## All files preview

`/admin/files` uses `AdminFilesBrowser` with the shared `UploadsToolbar` and `FilesMasonryModal`, enabling the same media preview, navigation, download, share, information, and deletion flow as Uploads. `canManageFiles` enables deletion and quarantine/restore for other users' files. Quarantine accepts an optional reason and uses the existing library mutation endpoints `/api/v1/files/{uuid}/quarantine`; restoration uses DELETE on that path. File deletion uses `/api/v1/files/bulk-delete`. Successful moderation closes the stale preview and refreshes the library. Leaving a masonry clears its selected preview.

Thumbnail regeneration remains owner-only because the backend's `/api/v1/files/{uuid}/regenerate-thumbnail` handler filters by owner. The disabled control explains this restriction. Cross-owner regeneration needs a backend change before it can be enabled.

## References and validation

Behavior was compared with the original chibisafe frontend in the sibling `chibisafe/packages/next` checkout, including admin Users and Invites pages, and current backend implementation in `backend/apps/api/src/routes/v1`. Unlike the original invite page, invites now live inside Users and use the current one-time token contract. The checked-in OpenAPI schema remains unchanged by this work. The hosted docs endpoint rejected a read attempt with HTTP 403.

Focused tests cover invite status precedence, expiry boundaries, local-time conversion, and no-content mutation responses. The stale file sorting fixture now includes the required `processingStatus` schema field. Earlier implementation checks did not include browser automation for invites or file moderation.

## Admin filtering and read-only memberships

Uploader links in All Files card footers and file information open `/admin/files?userUuid=<uuid>`. All Files calls `POST /api/v1/search` with `scope: { kind: 'all' }`; uploader filters use `{ kind: 'uploader', uploaderUuid }`. IP links open `/admin/files?ip=<address>`, and the Filters popover also accepts an exact IP address. Uploader and IP filters can be combined. Clearing either preserves the other. Text, type, inclusive UTC dates, sort, and pagination are sent to the backend. Only the requested 50-file page is fetched; the backend count drives pagination. No complete-library fetch, local filtering, or local sorting remains.

Requests are abortable and cache under the library query prefix with every filter, scope, sort, and page in the key. Mutations invalidate this cache. Filter changes reset pagination and selection. File ownership and uploader summaries come directly from search results. Missing uploader summaries fall back to the UUID in the filter label.

File information in admin mode renders folder/tag chips only when memberships exist, with no pickers or remove controls. Admin bulk menus also omit folder/tag assignment. Both uploader and IP links close the preview. Backend permissions remain authoritative: all-files search requires `canManageFiles`; uploader scope requires `canManageUsers`, and combining uploader with IP also requires `canManageFiles`. Denied requests are displayed with a retry action.

Uploads, folder contents, tag contents, and file pickers use the same search contract with personal scope. Initial route requests now use search too, preserving folder/tag restrictions and matching subsequent filter requests. Public shares retain their public endpoint. Quarantine retains `GET /api/v1/files?scope=all&quarantine=true`, because search has no quarantine-only filter. It shares the admin browser with list view by default, paginated sorting, exact IP filtering, and metadata-only inspection; see [Quarantined files](quarantine.md). IP-ban files retain their dedicated endpoint because it permits `canManageIPBans` without requiring `canManageFiles`. These are intentional exceptions to search consolidation.

Focused tests cover scope and combined IP/text/type/date/sort request bodies, pagination offsets, preserving backend counts and ownership, one request per requested page even for large totals, cancellation forwarding, and permission errors. Key files are `AdminFilesBrowser.tsx`, `utils/libraryQueries.ts`, and `utils/libraryQueries.test.ts`. The obsolete `utils/adminFiles.ts` fetch-all helper and its tests were removed.

## Administration modal

`src/components/Sidebar.tsx` hides the entire Admin category when the viewer has no permitted admin links, including in development. The development-only Style link appears only inside a visible Admin category. Main navigation omits Snippets until that feature is available.

The Admin sidebar now has one **Administration** entry for Settings, Roles, Audit log, Statistics, and Impersonation. It opens over the current dashboard page, using the account dialog's surfaces, keyboard-accessible vertical tabs, mobile horizontal tabs, and independent panel scrolling. Users, All files, Quarantine, and Bans remain in the sidebar. Dashboard links accept `?admin=settings|roles|audits|statistics|impersonation`. Closing removes only that parameter. `/admin/settings`, `/admin/roles`, `/admin/audits`, and `/admin/statistics` redirect into the corresponding panel over Uploads.

Settings checks `canManageSettings` before displaying the administrative form. Saving sends typed booleans (including unchecked false), integer values, and a comma-separated extension list converted to an array. It shows pending, error, and success feedback. Settings and role forms invalidate their modal query data after mutations. Backend authorization remains authoritative.

Every setting has a descriptive label and persistent explanation adjacent to its control. Labels and descriptions are associated with inputs and switches for assistive technology. `utils/instanceSettings.ts` defines metadata for every key in the generated `Settings` contract; adding a contract key requires supplying its description. Copy follows the current backend rather than legacy setting names: default quota only seeds the initial user role, the site URL is the passkey origin fallback, the signing secret is reserved and unused by the current account session flow, folder identifier length affects share links, and post-processing concurrency applies to bulk uploads. The signing secret is concealed with a reveal button.

Default user quota and maximum upload size use the shared amount and MB/GB/TB selector from the role quota editor. These are decimal units, matching existing quota controls and `formatBytes`; existing binary-sized defaults round-trip exactly. Default quota offers Unlimited (-1) and preserves zero. Maximum upload size requires at least one byte and has no Unlimited option. The server action converts amounts to integer bytes and rejects invalid units, negative amounts, overflow, and upload limits that round to zero. Identifier lengths accept whole numbers from 4 to 64; processing concurrency accepts 1 to 64. The generated schema remains unchanged.

Settings dispatches its action from `onSubmit` inside a React transition, preserving pending feedback and native validation while saving in place. Assigning the action directly to the form causes React's automatic reset to restore React Aria controls to their initial values, including a stale storage unit; saving in place preserves the submitted switches, amount, unit, and Unlimited choice.

Focused tests cover size conversion and validation, exact byte round-trips, complete user pagination, disabled memberships, multiple role assignments, API failures, incomplete lists, and cancellation. Browser checks against an isolated fixture verified descriptions and accessible associations for all 15 settings, saving decimal amounts and units, preserving unchecked and checked switches, Unlimited, retaining the saved unit after submission and reload, member counts and usernames across API pages, empty roles, disabled badges, roles-only permission gating without a users request, and the Users visibility toggle and summary. Settings, Roles, and Users were checked at 390px and desktop widths. These checks do not mutate a live backend.

Audit log uses `GET /api/v1/audit-logs` with pages of 25 and server filters for action, target type, actor UUID, and inclusive UTC dates. Applying or clearing filters and selecting an actor reset pagination. Entries show action, actor, authentication method, target, and UTC timestamp. Disclosures contain event/actor/API-key identifiers, IP, user agent, and the backend-provided metadata. Metadata is rendered as text; backend redaction is preserved. Loading, empty, error/retry, and refresh states are provided. Audit queries are discarded on unmount. The backend requires `canManageUsers`.

Statistics uses `GET /api/v1/statistics` for personal library totals, file breakdowns, UTC activity, duplicates, file-size rankings, media dimensions, organization, and metadata coverage. The API requires authentication without an admin permission check and scopes results to the caller. Administration retains its existing settings permission gate, and the panel explicitly says Your library. System measurements and instance-wide aggregates remain unavailable. See [Library statistics](statistics.md) for scope and behavior.

### Impersonation investigation and behavior

The local backend implementation (`apps/api/src/routes/v1/auth.ts`, `middlewares/auth.ts`, and `services/session.ts`) preserves `files.session_token` in the HttpOnly `files.admin_session_token` cookie and creates a target-user session. Authentication resolves the target user's permissions, so this is real account access, not a read-only preview. It is useful for inspecting that user's library and reproducing permission/ownership behavior. Mutations act on the target account. The inspected passkey route rejects impersonated mutations. Other account restrictions must remain backend-enforced; the frontend does not claim that all sensitive actions are blocked.

The local checkout predates the generated contract's `GET /api/v1/auth/impersonation` (`canReturn`) and `/users/me` `impersonating` flag. The implementation follows that current contract. Starting requires the return-status endpoint to succeed, management permission, no existing impersonation/backup cookie, and a different target. The UI excludes disabled accounts and presents a confirmation. An older backend missing the status endpoint shows an error and cannot start impersonation through this UI.

Server functions call `POST /api/v1/auth/impersonate` with `userUuid`, or `POST /api/v1/auth/stop-impersonation`. Both cookies are forwarded only to the configured backend, and returned cookie attributes use the same production behavior and HTTP development exception as login. Preflight session rotation is propagated to subsequent requests and the browser. Session tokens never enter client-side state or query data.

A dashboard banner shows the target name and Return to admin, independent of target management permissions. The return action checks `canReturn` before calling stop. Missing recovery has a sign-in fallback. If the target session expires, the dashboard redirects to login; that page also mounts the return banner when the backup admin-session cookie exists. Switching identities cancels/clears the query cache and fully reloads Uploads. A storage event tells other open dashboard tabs to reload too, when browser storage is available. Active uploads in the current tab prevent switching; other tabs share cookies and are explicitly mentioned in confirmation. These behaviors cannot coordinate unrelated browser clients. Impersonation is not a substitute for backend authorization or a sandbox for testing destructive operations.

The dashboard banner enables `GET /api/v1/auth/impersonation` only when the server-loaded viewer reports `hasAdminSession`, derived from the presence of the HttpOnly backup cookie. Ordinary sessions, including administrators, make no banner status requests on mount, focus, or reconnection. The login loader provides the same cookie-presence hint separately so recovery still works without a valid target session. An impersonated viewer without a backup cookie retains the sign-in fallback. Cookie presence is only a fetching hint; `canReturn` and the return action still require backend verification. Opening impersonation settings and starting/stopping impersonation retain their explicit status checks. Only the presence boolean is serialized, never a session token.

Key additions: `components/admin/{AdminSettingsDialog,AuditSettings,ImpersonationSettings}.tsx`, `actions/impersonation.ts`, and `utils/{adminSettings,instanceSettings}.ts`. The generated schema was not edited. Audit behavior was compared with the sibling backend website's audit page and current backend query implementation; the original frontend has no equivalent modal or impersonation management UI in the inspected checkout.

Focused tests cover inclusive UTC boundaries, invalid/inverted dates, pagination, section validation, typed settings submission, and the server-supplied recovery hint. An isolated Chromium regression verifies zero banner status requests for ordinary sessions after mount, stale focus, and reconnection; explicit checks when opening impersonation settings; dashboard recovery with a backup cookie; the missing-backup sign-in fallback; and login recovery after target-session expiry. Live session switching remains unverified; no real user was impersonated during development.

### Permission-aware navigation and compact roles

The default layout loads a minimal viewer (UUID, username, effective permissions, and impersonation flag) before dashboard navigation. `ViewerContext` shares it with both sidebars, the admin modal, the return banner, and account settings. No legacy API-key value is serialized in this viewer. Sidebar entries and modal tabs follow their actual management permissions, including custom roles: users/audits/impersonation require `canManageUsers`, roles require `canManageRoles`, instance settings/statistics require `canManageSettings`, file moderation requires `canManageFiles`, and bans require `canManageIPBans`. Users with no relevant permissions see no Admin sidebar section. Impersonation uses the target's permissions.

Direct admin routes redirect to Uploads before their loaders run when access is missing. Unauthorized `admin` search panels never mount. Settings no longer fetches identity inside a retrying settings query; it uses the shared viewer gate, then requests settings once without automatic retries. The return-status query is shared for 60 seconds and does not retry failures. Backend authorization remains authoritative.

New role is aligned with the Roles title/subtitle. Role records now use full-width wrapping rows instead of a fixed 800px table. Name/quota and actions share a row where space allows, with permission disclosure below. Narrow screens wrap actions without horizontal scrolling.

The audit authentication label describes how the recorded request authenticated. “Session” means browser-session authentication; it does not indicate a role or prove that the event was not impersonated. API-key, anonymous, and system authentication are separate values.

### Immediate dialog interactions

Administration's sidebar trigger, tab selection, and dismissal now use `adminSettingsSectionAtom` instead of router navigation. Opening renders the dialog immediately with the already-loaded viewer; each panel loads its own data inside the dialog. Normal open/close/tab interactions do not rerun layout identity requests or page loaders.

`?admin=...` and legacy redirect URLs remain supported as dialog entry points. Closing a deep-linked dialog clears local state immediately, then removes the URL parameter in the background. Changing tabs stays local, like account settings. Leaving the page clears the local dialog state. The existing permission checks still determine which tabs and panel contents may render.

The dialog reads and validates its `admin` entry parameter from the same current location as the pathname. During navigation, matched-route search data may briefly refer to the previous page; using it could reopen a just-closed dialog when following a role member link. Keeping these values together prevents that race, including deep-linked Roles panels.

### Audit actor picker

The Actor filter is a searchable React Aria combobox showing usernames and selecting user UUIDs. The audit API calls the query parameter `actorUuid`; it is not renamed to `userUuid`. **Any user**, the clear button, and Clear filters leave the actor filter unset, so `actorUuid` is omitted from the request. Changes remain drafts until Apply filters; clicking an actor in an event still applies that user immediately and synchronizes the picker.

`AuditActorPicker` loads `/api/v1/users` on first focus, following every page in batches of 100. The endpoint has no username-search parameter, so matching runs locally over the complete list. Loading and retry feedback are explicit. Only UUID and username are retained as choices. A user selected from an event remains displayed while choices load or if the account is no longer in the list. Event details label the identifier **Actor user UUID**.
