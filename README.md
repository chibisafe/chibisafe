<p align="center">
  <img src="apps/frontend/public/og/site.png" width="900" alt="Chibisafe. Your files, your space.">
</p>

<p align="center">
  <a href="#whats-new-in-v7"><img src="https://img.shields.io/badge/chibisafe-v7-4169e1?style=flat-square" alt="Chibisafe v7"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT license"></a>
  <a href="https://discord.gg/5g6vgwn"><img src="https://img.shields.io/badge/Chat%20%2F%20Support-Discord-5865F2?style=flat-square&amp;logo=discord&amp;logoColor=white" alt="Chat and support on Discord"></a>
  <a href="https://www.patreon.com/pitu"><img src="https://img.shields.io/badge/Support-Patreon-ff424d?style=flat-square&amp;logo=patreon&amp;logoColor=white" alt="Support Chibisafe on Patreon"></a>
  <a href="https://buymeacoffee.com/kana"><img src="https://img.shields.io/badge/Support-Buy%20me%20a%20coffee-ffdd00?style=flat-square&amp;logo=buymeacoffee&amp;logoColor=black" alt="Support Chibisafe on Buy Me a Coffee"></a>
</p>

# Chibisafe

[Documentation](https://chibisafe.app/docs/intro) · [Upgrade from v6](https://chibisafe.app/docs/installation/upgrade-from-v6)

## What is Chibisafe?

Chibisafe is a self-hosted file library and sharing service. Upload a screenshot, video, document, or archive and get a link you can send to anyone. Organize your files with folders and tags, browse them in a media gallery, or share a collection with one link.

Run it as a personal library, an invite-only instance, or a public uploader. Manage accounts, quotas, upload rules, and instance settings from the dashboard.

## Features

- **Upload and share.** Drop files into the library or a collection, share direct links, and download shared folders as ZIP archives when enabled.
- **Browse your media.** Switch between masonry and list views, preview images, video, audio, and text, and filter files by name, type, date, or tags.
- **Organize in bulk.** Select multiple files to update folder and tag memberships or delete them together.
- **Manage your instance.** Configure registration and anonymous uploads, issue invitations, assign roles and quotas, and quarantine files from the admin dashboard.
- **Connect your tools.** Generate a ShareX configuration from the dashboard or integrate other uploaders using API keys and the REST API.

## What's new in v7?

- **Rebuilt library and upload queue.** Paste files from the clipboard, resume interrupted uploads, and follow upload progress and thumbnail status.
- **Collaborative folders and richer shares.** Add collaborators to a folder, set expiry dates on public links, and share links with generated social previews. Sensitive folders can hide previews until the viewer chooses to reveal them.
- **Source and creator details.** Record a source link or reference, creator, publication date, and notes. Find related uploads by source or creator.
- **Account and access controls.** Sign in with passkeys or add an authenticator app to password sign-in, manage active sessions, scope API keys, and review administrative actions in the audit log.
- **Statistics and automation.** See your library's storage, upload activity, and duplicates. The API also includes an [OAuth-protected MCP server](#api-keys) for scoped access from compatible clients.

---

## Install with Docker

Chibisafe runs in one image from Docker Hub (`chibisafe/chibisafe`) or GHCR (`ghcr.io/chibisafe/chibisafe`). The container applies SQLite migrations and starts the application on HTTP port 24424.

Copy the [example environment file](docker/compose.env.example) to `chibisafe.env`. Set `PUBLIC_ORIGIN`, `INSTANCE_ADMIN_USERNAME`, and `INSTANCE_ADMIN_PASSWORD`, and use `openssl rand -hex 32` to generate `JWT_SECRET`. Replace `v7.0.0` below with the v7 release tag you want to deploy.

```sh
docker run -d --name chibisafe --restart unless-stopped \
  --env-file chibisafe.env \
  -p 127.0.0.1:24424:24424 \
  -v chibisafe-database:/app/database \
  -v chibisafe-uploads:/app/uploads \
  ghcr.io/chibisafe/chibisafe:v7.0.0
```

Point your HTTPS reverse proxy at port 24424. The [Docker deployment guide](https://chibisafe.app/docs/installation/running-with-docker) covers proxy settings, Compose, and builds from source.

### Migrate from v6

The bundled `migrate-v6` service reads your v6 database and media through read-only mounts. It exports a fresh v7 SQLite database, a consistent v6 backup, and a migration report. Follow the [v6 migration guide](https://chibisafe.app/docs/installation/upgrade-from-v6) to prepare the export and move your uploads.

## Development

Use Node.js 26.13 or later within Node 26 and pnpm 12.16.1.

```sh
pnpm install --frozen-lockfile
(umask 077; cp -n apps/api/.env.example apps/api/.env.development)
```

Fill in `INSTANCE_ADMIN_PASSWORD` (at least 12 characters and at most 72 UTF-8 bytes) and generate a unique `JWT_SECRET` with `openssl rand -hex 32` for this checkout. Use a separate environment for production.

```sh
pnpm db:migrate
pnpm dev
```

The frontend runs at `http://localhost:24424` and the API listens on loopback at port 3001. Use `DATABASE_FILE` in `apps/api/.env.development` to select a different SQLite database. The default is `database/local.db` at the repository root.

```sh
pnpm build
pnpm lint
pnpm test
```

The API reference is available at `/api/docs` and its OpenAPI document at `/api/docs/json`. See [frontend development](https://chibisafe.app/docs/contributing/development) for API overrides, package-level checks, and standalone builds.

## Architecture

- **Frontend** ([`apps/frontend`](apps/frontend)) uses TanStack Start, React, Vite, and Nitro. It serves the UI, proxies browser API requests, and forwards clean media URLs to the API.
- **API** ([`apps/api`](apps/api)) uses Fastify, Zod, Drizzle ORM, and SQLite. It owns authorization, storage, uploads, and background media processing.
- **Deployment** uses the [full-stack Compose configuration](docker/compose.yml). One image starts the frontend and a loopback-only API. The container applies database migrations before starting either process.

Database models live in [`apps/api/src/db/schema`](apps/api/src/db/schema). HTTP schemas live in [`apps/api/src/schemas`](apps/api/src/schemas). For more detail, see the [frontend architecture notes](https://chibisafe.app/docs/contributing/architecture) and [feature documentation](https://chibisafe.app/docs/intro).

### Development tooling

Shared dependency versions live in the pnpm workspace catalog. Drizzle ORM and Kit use the same release candidate. Create a migration with `pnpm db:generate descriptive_name`. Each migration lives in a timestamped folder under `apps/api/drizzle`.

The API uses TypeScript 7 and Vite+ for type checking, formatting, and tests. The frontend uses TypeScript, Vite, Biome, and Node's test runner. Run `pnpm test:coverage` for API coverage, or `pnpm exec vp run --no-cache -r build` to force a workspace build.

Vite+ also manages Git hooks. The pre-commit hook formats and lints staged files according to the workspace configuration, then runs workspace type checks and builds. The commit-message hook validates commit messages. Set `VP_GIT_HOOKS=0` when installing in CI or containers.

When upgrading a checkout whose `core.hooksPath` still points to Husky, run `git config --unset core.hooksPath` and then `pnpm run prepare` to install the Vite+ dispatcher.

## API and operations reference

### API caching

Search results and public shared-folder summaries and file pages use the existing API response cache. `API_CACHE_BACKEND` selects `memory` by default, or `redis` or `cloudflare`. `API_RESPONSE_CACHE_TTL_SECONDS` defaults to 300; `API_RESPONSE_CACHE_ENABLED=false` bypasses response caching.

Search cache keys include the caller, effective file-management permission, resolved scope, filters, sorting, pagination, and file/folder/tag revisions. Duplicate or reordered tag selections and omitted pagination defaults share entries. Validation, OAuth scopes, and collection access are checked before cache access. REST and MCP searches use the same cached data. Search HTTP responses remain private and `no-store`.

Public folder cache keys include the share identifier, route, and file-page options. Every request checks that the share exists and has not expired before reading cached data. Browser responses remain `no-store`. Cached summaries include the cover, file count, and current ZIP-download policy; cached pages contain only the public metadata.

Internal `getSetting()` calls share one parsed settings snapshot in each API process. Returned arrays are copied so callers cannot modify the snapshot. Reads inside a database transaction bypass the snapshot, preventing uncommitted values from surviving a rollback. This internal snapshot is separate from the configurable response cache.

Both response caches and the internal settings snapshot use the SQLite change token. Writes from this process or another database connection invalidate their entries, including direct metadata, membership, or settings edits. The token covers the whole database, so unrelated writes also cause cache misses.

### File lists

`GET /api/v1/files` uses `scope=personal` by default. Use `scope=all` to list every file or `scope=uploader&uploaderUuid=<uuid>` to list one uploader's files. All-files scope requires `canManageFiles`; uploader scope requires `canManageUsers`. The response includes the selected `user` for uploader scope. Use `sort=newest|oldest|name-asc|name-desc|largest|smallest` to sort before pagination; the default is `newest`. The optional `ip` parameter filters within the selected scope; using it with uploader scope also requires `canManageFiles`. The `admin=true` query parameter and `GET /api/v1/users/:uuid/files` route are removed.

`POST /api/v1/search` accepts the same scopes in its JSON body as `{"scope":{"kind":"all"}}` or `{"scope":{"kind":"uploader","uploaderUuid":"<uuid>"}}`. Omit `scope` to search your own files. Search applies filename, type, upload date, IP address, and sort options before pagination, and `count` reports the number of matching files. Use `{"ip":"192.0.2.1"}` for your own uploads, or combine `ip` with `scope`. In a shared folder, users without `canManageFiles` can search by IP only among files they uploaded. Searching one uploader by IP requires both `canManageUsers` and `canManageFiles`; searching all files by IP requires `canManageFiles`.

### Invitations

Users with `canManageUsers` can issue and revoke invitations. Each invitation creates one account with the normal user role.

Generate an invitation code from the repository root:

```sh
pnpm invite
pnpm invite --expires-in 30 --origin https://files.example.com
```

Use `--origin` only when you operate a separate registration page at that origin. In the deployed API container, run:

```sh
node --import=tsx src/invite.ts --expires-in 7
```

The CLI uses the configured `DATABASE_FILE` and records the creator as the system. It does not require a running API or an administrator session, and it does not grant administrator privileges. Initial administrator setup still uses the instance admin environment variables.

Copy the code when it is created. Recipients submit it as `inviteCode` with a username and password to `POST /api/v1/auth/register`. Only the hash is stored.

Run `pnpm db:migrate` before starting this version. The invite migration hashes existing codes, preserves redemption history, revokes unused invites without a verified issuer grant, and removes old invite codes from audit metadata. Unused invites imported from v6 are also revoked. Create new invites to replace them. Use the repository migration command (also used by the deployment migration image), which supplies the hash function required by the migration. The API returns `inviteCode` only from invite creation. Invite reads omit the `identifier` field. `DELETE /api/v1/invites/:uuid` revokes an invitation while retaining its history.

### Folder sharing and sensitive content

Creating public folder links requires `canCreateFolderLinks`. Clients can read public metadata at `/api/v1/folders/public/:shareIdentifier`. Revoking a share preserves direct file URLs.

Folder deletion keeps files by default. Owners can opt to permanently delete their files that belong only to that folder, including quarantined files, after confirming the folder name. Files owned by other users or attached to another folder are preserved. Purging removes affected tag memberships and cached ZIP exports, refreshes collection views, and records a folder purge in the audit log.

Collaborators can view the folder, add and remove their own files, and leave the folder. Uploading still requires their normal upload permission. Only the owner manages the folder and its sharing. The collaborator API accepts either `{ "uuid": "…" }` or `{ "username": "…" }` when adding someone; its list excludes the owner's membership.

Folders support a sensitive-content flag for clients displaying previews.

### API keys

The [OAuth-protected MCP server](https://chibisafe.app/docs/integrations/mcp) exposes scoped tools, per-user consent, and revocable connections at `/api/oauth/connections`. The frontend routes MCP, OAuth, and OAuth discovery requests on the public origin to the API.

Create a named API key and copy its secret immediately. Send it in the `X-API-Key` request header.

Third-party uploaders can use API keys from any origin. Browser clients must omit cookies, for example with `fetch(url, { credentials: 'omit', headers: { 'X-API-Key': key } })`. Keep `TRUSTED_ORIGINS` limited to your website origins: only those origins can use session cookies and sign-in endpoints. ShareX and CLI clients without an `Origin` header also work without adding origins.

Selected capabilities are intersected with the account's current role permissions. **Follow all account permissions** also follows future role changes. These flags control additional capabilities; even an empty selection retains normal access to the account's own files and collections and is not read-only. Keys cannot manage other API keys: those endpoints require a signed-in session.

Key creation now returns a one-time `key` field. List and update responses include `inheritsPermissions` to distinguish inherited permissions from an explicit empty `scope`. Send `scope: null` to inherit permissions, or an array to select capabilities. Only hashes are stored, and key-management responses disable caching. No database migration is required for this change.

### User and role administration

Managing users requires `canManageUsers`. Assigning roles requires `canManageRoles`; leaving roles unselected during account creation assigns the default `user` role, while clearing an existing account's selection removes its roles.

Roles support named permission sets and storage quotas in bytes, MiB, GiB, or unlimited. Permissions combine across roles; the largest quota applies, and any unlimited role makes storage unlimited. Changes apply to existing members immediately. Built-in `admin` and `user` roles can have their permissions and quota edited, but cannot be renamed or deleted. The API rejects and rolls back changes that would remove the last active holder of an existing user-management or role-management permission.

**Purge content** requires both `canManageUsers` and `canManageFiles` and confirmation by typing the username. It deletes that user's owned files, folders, and tags, including their files in other people's shared collections, but preserves the account and files owned by other users. Purges are audited and invalidate affected usage and collection caches. There is no database migration for these changes.

### Audit log

Accounts with `canManageUsers` can filter audit events by action, target type, actor user ID, and inclusive UTC dates.

System events and events whose actor or API key has been deleted remain readable. This displays the API's recorded events, not a complete history of every file operation. API-key event IDs now use the key's public UUID, pagination has deterministic ordering, and audit responses disable caching. The instance secret is redacted from historical settings-event responses and from new audit records. No migration is required.

### Quarantine

Accounts with the Manage all files permission (`canManageFiles`) can quarantine and restore files.

Quarantine preserves folder and tag membership, replaces library previews with an unavailable indicator, excludes collection covers and ZIP exports, and records quarantine, restore, and bulk-delete actions in the audit log. Restoring makes the original links available again. Previously downloaded or externally cached copies cannot be recalled.

### IP bans

Accounts with `canManageIPBans` can manage bans for exact IPv4 and IPv6 addresses. Network ranges are not supported. Bans block uploads and authentication from the address; existing files remain available.

**Purge uploads** also requires `canManageFiles`. It permanently removes all uploads recorded against the address, including anonymous and quarantined files, while keeping the ban active. Review the uploads first, then type the address to confirm. Creation, edits, unbanning, and purging are recorded in the audit log.

### Thumbnail regeneration

Quarantined files, unsupported formats, and files the caller cannot manage are skipped.

The bulk regeneration API returns HTTP 200 with `regenerated`, `failed`, and `skipped` UUID arrays. It accepts up to 1,000 UUIDs and requires ownership or `canManageFiles`. Thumbnail generation must be enabled in settings, and FFmpeg must be available to the API.

### File sources

Files can store an optional free-form source, such as a post URL, artwork URL, artist name, or archive reference. Send `source` as a text field with `POST /api/v1/upload`, or as a JSON property when creating `POST /api/v1/upload-sessions`. Resumable uploads preserve it until completion. Existing clients can omit the field. Bulk upload does not accept source metadata.

```js
const body = new FormData();
body.append('source', 'https://www.pixiv.net/artworks/123456');
body.append('sourceCreator', 'Artist name');
body.append('file', file, filename);
```

Sources are trimmed, limited to 2,048 characters, and stored as `null` when blank or omitted. Upload clients should send the original post or artwork permalink when available. The service stores the reference without fetching it or requiring a URL.

`PATCH /api/v1/files/:uuid` accepts `{ "source": "reference" }`; `null` or blank clears it, and an omitted property leaves it unchanged. Only the owner can update it. Public shares omit sources, including folder covers.

Files also support an optional **Creator / artist** name, stored separately as `sourceCreator`. Owners can edit or clear either field independently. Creator names are trimmed and limited to 200 characters; blank or `null` clears the name. Uploads, resumable upload sessions, MCP uploads, and `PATCH /api/v1/files/:uuid` accept `sourceCreator`. Both fields are omitted from public shares. Run `pnpm db:migrate` before deployment to add the nullable creator columns; existing files retain their source references and start without a creator name.

The API also supports **Creator profile URL** (`sourceCreatorUrl`, HTTP(S), up to 2,048 characters), **Source title** (`sourceTitle`, up to 500 characters), **Source notes** (`sourceNotes`, plain text, up to 4,000 characters), and **Original publication date** (`sourcePublishedDate`, a valid `YYYY-MM-DD` date). Publication dates have no time or timezone and do not change the upload date. All fields are optional; blank or `null` clears an individual field, and omitted properties remain unchanged. These fields follow the same owner-editing and public-share privacy rules as the source reference. Run `pnpm db:migrate` before deploying the source-details change.

The multipart upload, resumable upload, and MCP upload APIs accept all six source fields. MCP clients can fill or clear them with `files_update_source`, and retrieve them with `files_get` or file search/list tools. Updating existing files requires the `files:write` OAuth scope; uploading metadata with a new file uses `files:upload`. No source metadata is fetched or inferred automatically.

Uploading the same file again fills missing source metadata fields for the authenticated owner but preserves existing values. Anonymous duplicate uploads never change existing source metadata. Run `pnpm db:migrate` before deploying this version.

### Resumable uploads and file filters

When anonymous uploads are enabled, clients can create a session without cookies or an API key. Save the returned `sessionUuid` and `sessionToken`. Send the token in `X-Upload-Session-Token` when uploading chunks, checking status, or canceling. The completed status includes the uploaded file in `result`. Anonymous sessions expire after 24 hours.

Select **Files without folders** in the file filters to find unassigned uploads. API clients can include `{"withoutFolders":true}` in `POST /api/v1/search`.

### Authenticator app

Open **Settings → Password** to set up an authenticator app. Confirm with your current password and the six-digit code, then save the one-time recovery codes. Enabling two-factor authentication signs out your other sessions. Passkey sign-in is still available.

When password sign-in returns `TWO_FACTOR_REQUIRED`, send the authenticator or recovery code in the `code` field of `POST /api/v1/auth/login`. Keep the instance's `JWT_SECRET` or configured signing secret stable so the API can decrypt authenticator keys. Run `pnpm db:migrate` before deploying these changes.

Source text supports a case-insensitive substring match or an exact, case-sensitive match of the complete stored reference. Free-text artist names and archive references work alongside URLs. Domain filters match HTTP(S) hostnames, ignore case, ports, a trailing dot, and the `www.` prefix, and keep other subdomains separate. Enter a hostname such as `pixiv.net`, without a protocol or path.

`POST /api/v1/search` accepts `source: { "kind": "contains", "value": "artist" }`, or `source: { "kind": "exact", "value": "https://example.com/post/123" }`, plus optional `sourceDomain: "example.com"` and `sourceCreator: { "kind": "exact", "value": "Artist name" }` filters. Creator filters support `contains` and `exact`; both ignore case. These filters apply before counting and pagination and use the existing search scope permissions. The MCP `files_search` tool accepts the same fields. Existing sources remain searchable without reindexing.

### Resumable uploads

Resumable uploads use chunks. Sessions expire after 24 hours.

### URL uploads and media limits

`POST /api/v1/upload-from-url` requires upload permission and accepts public HTTPS URLs on port 443. Downloads have a two-minute deadline, including DNS resolution, at most three redirects, and a 90 MiB limit or the lower instance limit. Each redirect is validated and each connection uses a pinned public IP address. The API permits four URL uploads at once, with at most two per account. Excess requests return `429` with `Retry-After: 5`.

Post-processing and thumbnail generation each permit two active jobs and 32 queued jobs per API process. Queue overflow marks processing as failed; the stored file remains available for retry. FFmpeg uses an allowlist of input formats and the local-file protocol, rejects frames above 40 million pixels, and limits each invocation to 30 seconds with forced termination after one additional second. Thumbnails fit within 320 × 320 pixels. Large or unsupported media can remain stored even when preview generation fails.

The full-stack Compose configuration caps the application container at 256 processes and threads, 1 GiB of memory, and two CPUs. These limits take effect when the API container is recreated.

### Live processing updates

The API emits upload assembly and file-processing events.

Preview processing status is stored in file metadata and returned by file lists, search, shared folders, and file details. Pending and failed indicators survive refreshes and browser restarts; successful regeneration clears failures. Files created before status tracking retain an unknown status, and disabled or unsupported previews are skipped. At API startup, interrupted pending jobs are marked failed so they can be retried. Preview jobs run inside a single API process; concurrent regeneration requests for the same file share one job.

The processing-status change includes a database migration. Run the normal API migration command before starting the updated server.

## Contributors

Chibisafe was created by [Pitu](https://github.com/Pitu). See [everyone who has contributed](https://github.com/chibisafe/chibisafe/graphs/contributors).
