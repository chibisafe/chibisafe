# Dashboard page headers

`src/components/PageHeader.tsx` provides the dashboard index-page presentation: a small blue uppercase label, a large heading, optional primary actions aligned with the heading, and an optional result summary underneath. Actions wrap on narrow screens. Existing toolbars occupy the full width below the header.

| Route | Label | Heading | Primary action |
| --- | --- | --- | --- |
| `/uploads` | Files | All you own | Upload files |
| `/folders/$uuid` | Folders | Folder name | Settings and Upload files into folder |
| `/tags/$uuid` | Tags | Tag name | Settings and Upload files with tag |
| `/folders` | Folders | Everything in its place | Create Folder |
| `/tags` | Tags | Find your files | Create Tag |
| `/admin/users` | Users | Manage your users | New user |
| `/admin/users?section=invites` | Users | Invite people in | Create invite |
| `/admin/files` | Files | Across your instance | None |
| `/admin/quarantine` | Quarantine | Files under review | None |
| `/admin/bans` | IP bans | Blocked IP addresses | Ban new IP |

Paginated collections and file browsers show the result count and page indicator once under the heading. Previous/Next controls remain above and below the contents, without duplicate summaries. Users and bans retain their existing unpaginated tables and show only the API result count. The invites tab retains its own loading/empty/error feedback and has no header count. Loading/error text replaces unavailable summaries.

Create actions retain their existing permissions and dialogs. Tags and bans no longer render an otherwise empty action-only toolbar panel. Folder search/sort, file filters, user tabs, selection, and mutation behavior remain unchanged. Folder and tag detail pages use the shared header with their collection name, scoped Upload files action, and a single count/page summary. Settings sits immediately before Upload files in this header. Banned-IP detail pages retain their existing layout. The uploads pending state uses the same header wrapper as the loaded page.

Key consumers are `CollectionBrowser.tsx`, `AdminFilesBrowser.tsx`, `UploadsHeader.tsx`, and the users/bans route components. `PaginationSummary` renders counts with an optional page number; `Pagination` can hide its summary while retaining its controls and page-boundary correction.

This is a presentation change. API calls and backend authorization remain unchanged: folders/tags use their existing collection endpoints; users use `/api/v1/users` or `/api/v1/users/{uuid}`; invites use `/api/v1/invites`; bans use `/api/v1/ip-bans`; file browsing uses `/api/v1/search`, with quarantine using `/api/v1/files?scope=all&quarantine=true`. No schema regeneration or product behavior port is involved.

Validation: TypeScript, focused Biome checks, and the production build pass. An isolated browser fixture covered all seven index pages at 1440px and 390px widths, single header summaries, paired controls where applicable, admin file pagination from both positions, the invites tab, and opening/cancelling the relocated create dialogs. No browser runtime errors or horizontal page overflow were observed. This verifies presentation and interactions against fixtures, not live backend mutations.

Folder/tag detail follow-up: TypeScript and focused Biome checks pass. Browser fixtures verified collection headings, one summary, scoped header upload controls, top/bottom pagination, Settings dialogs, and mobile bounds on both detail routes.
