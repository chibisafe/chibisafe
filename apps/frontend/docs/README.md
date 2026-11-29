# Project documentation

This folder holds architecture and feature notes for the chibisafe frontend. The repository overview and working conventions are in [AGENTS.md](../AGENTS.md).

## Documents

- [Frontend development](development.md)

- [Node/pnpm tooling](node-pnpm.md): backend-aligned runtime and package manager, scripts, test migration, SSE compatibility, and deployment checks.

- [Sharing metadata and crawler controls](sharing-metadata.md): generated album cards, cover concealment, image caching and packaging, public-page indexing, social video embeds, AI crawler denial, and deployed media protection.

- [Frontend security hardening](security-hardening.md): audit remediation in the frontend, trusted client identity, media containment and native playback, account guards, and backend follow-ups.

- [Docker Compose deployment](docker.md): separate frontend and backend services, frontend API/media proxy on HTTP port 24424, trusted edge forwarding, and v6 database migration with media dimension scanning.

- [Dashboard page headers](dashboard-page-headers.md): shared headings, primary actions, result summaries, and pagination placement.

- [Navigation performance](navigation-performance.md): shared route/query caches, intent preloading, session freshness, and measured transitions.

- [Gallery pagination](gallery-pagination.md): URL-backed pages, search and filters, refresh/history restoration, direct page jumps, and the backend offset contract.

- [Homepage and library overview](overview-homepage.md): public landing page, dashboard summary, and Files navigation.

- [Dashboard implementation inventory](dashboard-gaps.md)
- [TanStack Start architecture](architecture.md)
- [Authentication and account API](authentication.md): session redirects, public-route isolation, loader/action safeguards, and upload/SSE recovery.
- [Account settings, API keys, passkeys, and registration](account-settings.md)
- [Quarantined files](quarantine.md): placeholders, metadata-only inspection, supported toolbar controls, and media caching.
- [NSFW file thumbnails](nsfw-thumbnails.md): folder-membership masking, individual reveal controls, and the saved browser preference.
- [File preview](file-preview.md): deferred gallery thumbnails, hover/focus video previews, media/text previews, native downloads, file information, source/creator attribution editing and related-file filters, and folder/tag memberships.
- [Uploads browser](uploads-browser.md): full-width library cards, ownership labels, detail header actions, and file browsing.
- [Bulk file actions](bulk-file-actions.md): background thumbnail feedback, staged folder/tag memberships, affected-file previews, moderation eligibility, and selection styling.
- [Library loading skeletons](library-loading.md)
- [API contract migration](api-migration.md)
- [Folders and sharing](folders.md)
- [Collaborator API investigation and ZIP capability gaps](folder-collaboration.md)
- [Tags](tags.md)
- [Component library study](component-library.md)
- [ShareX configuration](sharex.md)

For each implemented feature, record its user flow, routes, backend endpoints, permissions, important source files, decisions, and remaining gaps against the existing chibisafe frontend. Update the document when the implementation changes.

- [Server request logging](request-logging.md): terminal request/status/timing logs, function names in development and production, and diagnosing stalled calls.

- [Library completion pass](library-completion.md): current Uploads/Folders/Tags gap recheck, changes, verification, and remaining limits.

- [Automatic upload foundation](upload-foundation.md): transport selection, bounded queue, retries, reload recovery, file drops, clipboard uploads, and backend follow-ups.

- [Administration and user management](admin-management.md): user overview pages, explained settings, shared storage unit controls, linked role member lists, saved disabled-account filtering, shared role pills and stable user columns, audit filters, impersonation and session recovery, invitations, and file moderation.
- [Library statistics](statistics.md): personal inventory totals, file composition, UTC upload activity, duplicates, media shapes, organization, and metadata coverage inside Administration.
